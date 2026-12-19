"""知识库归档异步导出服务。

导出任务在 worker 内分块读取数据库与原件并流式写 ZIP：
- 导出包内不包含 user_id、本地存储路径、API Key 与向量；
- manifest 计数与 checksums 覆盖全部文件；
- 任一原件缺失或写入异常都会失败并清理半成品，绝不留下残缺的 ready 包。
"""

from __future__ import annotations

import asyncio
import csv
import hashlib
import io
import json
import re
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any, cast

from core.infra.logging_config import get_logger
from repository.kb_transfer_jobs import get_export_job, update_export_job

from kb_package.archive import ArchiveWriter, PackageError
from kb_package.format import (
    EXPORT_PRESETS,
    EXPORT_TTL_HOURS,
    PACKAGE_TYPE_ARCHIVE,
    PACKAGE_TYPE_CSV,
    PACKAGE_TYPE_ORIGINALS,
    PRESET_ARCHIVE,
    PRESET_CSV,
    PRESET_ORIGINALS,
    SCHEMA_VERSION,
)
from kb_package.paths import export_artifact_path

logger = get_logger(__name__)

# 仅导出影响解析/分块的配置；不导出界面模型引用与可能很大的头像 data URL。
_PARSER_EXPORT_KEYS = (
    "chunk_size",
    "overlap",
    "contextual_retrieval",
    "title_index",
    "image_index",
    "pdf_enhanced_parsing",
    "processing_mode",
    "chunk_condition",
    "chunk_length_threshold",
)


class JobCancelledError(Exception):
    """导出任务在运行中被用户取消。"""


def sanitize_parser_config(config: Any) -> dict[str, Any]:
    if not isinstance(config, dict):
        return {}
    return {key: config[key] for key in _PARSER_EXPORT_KEYS if key in config}


def _safe_filename(name: str, fmt: str | None) -> str:
    base = re.sub(r"[\\/:*?\"<>|\x00-\x1f]", "_", (name or "document").strip()) or "document"
    base = base[:120]
    suffix = f".{fmt}" if fmt and not base.lower().endswith(f".{fmt.lower()}") else ""
    return f"{base}{suffix}"


def _sha256_file_sync(path: Path) -> str:
    hasher = hashlib.sha256()
    with path.open("rb") as handle:
        while True:
            block = handle.read(1024 * 1024)
            if not block:
                break
            hasher.update(block)
    return hasher.hexdigest()


def _csv_line(row: list[Any]) -> str:
    buf = io.StringIO()
    csv.writer(buf).writerow(row)
    return buf.getvalue()


def normalize_export_options(preset: str, options: dict[str, Any] | None) -> dict[str, Any]:
    raw = options or {}
    normalized = {
        "includeOriginals": bool(raw.get("includeOriginals", preset != PRESET_CSV)),
        "includeDisabledChunks": bool(raw.get("includeDisabledChunks", True)),
        "includeQA": bool(raw.get("includeQA", True)),
        "includeFailedItems": bool(raw.get("includeFailedItems", False)),
    }
    if preset == PRESET_ORIGINALS:
        normalized["includeOriginals"] = True
    if preset == PRESET_ARCHIVE:
        normalized["includeOriginals"] = bool(raw.get("includeOriginals", True))
    return normalized


async def _chunk_page(
    session: Any,
    store: Any,
    *,
    item_id: str,
    user_id: str,
    offset: int,
    limit: int,
    is_postgres: bool,
) -> list[dict[str, Any]]:
    if is_postgres:
        from sqlalchemy import text

        rows = await session.execute(
            text(
                """
                SELECT id, text, tags, metadata, enabled
                FROM vector_chunks
                WHERE knowledge_item_id = :aid AND user_id = :uid
                ORDER BY
                    CASE
                        WHEN metadata->>'chunk_index' ~ '^[0-9]+$'
                        THEN (metadata->>'chunk_index')::int
                    END NULLS LAST,
                    id
                LIMIT :lim OFFSET :off
                """
            ),
            {"aid": item_id, "uid": user_id, "lim": limit, "off": offset},
        )
        chunks: list[dict[str, Any]] = []
        for row in rows.fetchall():
            chunks.append(
                {
                    "id": row[0],
                    "text": row[1],
                    "tags": row[2] if row[2] else [],
                    "metadata": row[3] if row[3] else {},
                    "enabled": bool(row[4]) if row[4] is not None else True,
                }
            )
        return chunks
    # 非 PostgreSQL 环境（开发/测试回退）：通过向量库抽象读取，便于替身测试。
    result = await store.list_knowledge_item_chunks(
        item_id, user_id, limit=limit, offset=offset
    )
    return cast(list[dict[str, Any]], result)


async def _iter_item_chunks(
    session: Any,
    store: Any,
    *,
    item_id: str,
    user_id: str,
    include_disabled: bool,
    is_postgres: bool,
    page_size: int = 500,
) -> AsyncIterator[dict[str, Any]]:
    offset = 0
    while True:
        page = await _chunk_page(
            session,
            store,
            item_id=item_id,
            user_id=user_id,
            offset=offset,
            limit=page_size,
            is_postgres=is_postgres,
        )
        if not page:
            break
        for row in page:
            if not include_disabled and not row.get("enabled", True):
                continue
            yield row
        if len(page) < page_size:
            break
        offset += page_size


def _chunk_record(item: Any, chunk: dict[str, Any], seq: int) -> dict[str, Any]:
    metadata = dict(chunk.get("metadata") or {})
    metadata.pop("embed_model", None)
    position = metadata.get("chunk_index")
    if not isinstance(position, int):
        position = seq
    kind = "qa" if metadata.get("qa") else "text"
    return {
        "sourceItemId": item.id,
        "sourceChunkId": str(chunk.get("id") or ""),
        "position": position,
        "kind": kind,
        "text": chunk.get("text") or "",
        "tags": list(chunk.get("tags") or []),
        "enabled": bool(chunk.get("enabled", True)),
        "metadata": metadata,
    }


def _qa_record(item: Any, chunk: dict[str, Any], seq: int) -> dict[str, Any] | None:
    metadata = chunk.get("metadata") or {}
    qa = metadata.get("qa")
    if not qa:
        return None
    if isinstance(qa, dict):
        return {
            "sourceItemId": item.id,
            "sourceChunkId": str(chunk.get("id") or ""),
            "position": seq,
            "question": qa.get("question") or qa.get("q") or "",
            "answer": qa.get("answer") or qa.get("a") or "",
            "raw": qa,
        }
    return {
        "sourceItemId": item.id,
        "sourceChunkId": str(chunk.get("id") or ""),
        "position": seq,
        "question": "",
        "answer": str(qa),
        "raw": qa,
    }


async def _check_cancelled(job_id: str) -> None:
    job = await get_export_job(job_id)
    if job is None or job.get("status") == "cancelled":
        raise JobCancelledError()


async def _write_archive_package(
    writer: ArchiveWriter,
    *,
    job_id: str,
    user_id: str,
    kb: Any,
    items: list[Any],
    session: Any,
    store: Any,
    is_postgres: bool,
    options: dict[str, Any],
    manifest_base: dict[str, Any],
) -> dict[str, int]:
    from kb_package.archive import _sha256_file

    include_originals = bool(options.get("includeOriginals", True))
    include_disabled = bool(options.get("includeDisabledChunks", True))
    include_qa = bool(options.get("includeQA", True))

    unique_assets: dict[str, tuple[str, Path]] = {}
    asset_by_item: dict[str, tuple[str, str]] = {}
    if include_originals:
        for item in items:
            src = Path(item.storage_path) if item.storage_path else None
            if src is None or not src.is_file():
                raise PackageError(
                    "MISSING_ASSET",
                    f"条目「{item.name}」的原始文件缺失，无法生成完整归档包",
                    {"sourceItemId": item.id},
                )
            digest = await asyncio.to_thread(_sha256_file, src)
            arcname = f"assets/{digest[:2]}/{digest}"
            asset_by_item[item.id] = (arcname, digest)
            unique_assets.setdefault(digest, (arcname, src))

    writer.add_json(
        "data/knowledge_base.json",
        {
            "name": kb.name,
            "description": kb.description or "",
            "embedModel": getattr(kb, "embed_model", None),
            "parserConfig": sanitize_parser_config(getattr(kb, "parser_config", None)),
        },
    )

    item_rows: list[dict[str, Any]] = []
    for item in items:
        asset_path, content_hash = asset_by_item.get(item.id, (None, None))
        item_rows.append(
            {
                "sourceItemId": item.id,
                "name": item.name,
                "format": item.format,
                "knowledgeItemType": item.knowledge_item_type or "document",
                "sizeBytes": int(item.size_bytes or 0),
                "source": item.source if item.source in {"upload", "url"} else "upload",
                "tags": list(item.tags or []),
                "parseConfig": sanitize_parser_config(item.parse_config),
                "rawTextLength": item.raw_text_length,
                "indexStatus": item.index_status,
                "assetPath": asset_path,
                "contentHash": content_hash,
                "createdAt": item.created_at.isoformat() if item.created_at else None,
                "updatedAt": item.updated_at.isoformat() if item.updated_at else None,
            }
        )
    writer.add_jsonl("data/items.jsonl", item_rows)

    chunks_sink = writer.open_entry("data/chunks.jsonl")
    qa_sink = writer.open_entry("data/qa.jsonl") if include_qa else None
    chunk_count = 0
    qa_count = 0
    try:
        for item_index, item in enumerate(items, start=1):
            await _check_cancelled(job_id)
            seq = 0
            async for chunk in _iter_item_chunks(
                session,
                store,
                item_id=item.id,
                user_id=user_id,
                include_disabled=include_disabled,
                is_postgres=is_postgres,
            ):
                record = _chunk_record(item, chunk, seq)
                chunks_sink.write_text(
                    json.dumps(record, ensure_ascii=False, default=str) + "\n"
                )
                chunk_count += 1
                if qa_sink is not None:
                    qa_row = _qa_record(item, chunk, seq)
                    if qa_row is not None:
                        qa_sink.write_text(
                            json.dumps(qa_row, ensure_ascii=False, default=str) + "\n"
                        )
                        qa_count += 1
                seq += 1
                if chunk_count % 1000 == 0:
                    await update_export_job(
                        job_id,
                        progress={
                            "stage": "packing",
                            "percentage": 20
                            + min(60, int(60 * item_index / max(len(items), 1))),
                            "message": f"正在打包分块（已完成 {chunk_count} 块）",
                            "itemsDone": item_index - 1,
                            "itemsTotal": len(items),
                            "chunksDone": chunk_count,
                        },
                    )
            await update_export_job(
                job_id,
                progress={
                    "stage": "packing",
                    "percentage": 20 + min(60, int(60 * item_index / max(len(items), 1))),
                    "message": f"已处理 {item_index}/{len(items)} 个条目",
                    "itemsDone": item_index,
                    "itemsTotal": len(items),
                    "chunksDone": chunk_count,
                },
            )
    finally:
        chunks_sink.close()
        if qa_sink is not None:
            qa_sink.close()

    asset_count = 0
    for asset_index, (digest, (arcname, src)) in enumerate(unique_assets.items(), start=1):
        await _check_cancelled(job_id)
        actual = await asyncio.to_thread(writer.add_file, arcname, src)
        if actual != digest:
            raise PackageError(
                "ASSET_CHANGED_DURING_EXPORT",
                "导出过程中原始文件发生变化，请重试导出以保证归档一致",
            )
        asset_count += 1
        await update_export_job(
            job_id,
            progress={
                "stage": "packing_assets",
                "percentage": 80 + min(15, int(15 * asset_index / max(len(unique_assets), 1))),
                "message": f"正在打包原始文件 {asset_index}/{len(unique_assets)}",
            },
        )

    counts = {
        "items": len(items),
        "chunks": chunk_count,
        "qa": qa_count,
        "assets": asset_count,
    }
    manifest_base["counts"] = counts
    return counts


async def _write_originals_package(
    writer: ArchiveWriter,
    *,
    job_id: str,
    items: list[Any],
    manifest_base: dict[str, Any],
) -> dict[str, int]:
    file_count = 0
    for index, item in enumerate(items, start=1):
        await _check_cancelled(job_id)
        src = Path(item.storage_path) if item.storage_path else None
        if src is None or not src.is_file():
            raise PackageError(
                "MISSING_ASSET",
                f"条目「{item.name}」的原始文件缺失，无法生成原始文件包",
                {"sourceItemId": item.id},
            )
        arcname = f"files/{index:04d}_{_safe_filename(item.name, item.format)}"
        await asyncio.to_thread(writer.add_file, arcname, src)
        file_count += 1
        await update_export_job(
            job_id,
            progress={
                "stage": "packing_assets",
                "percentage": 10 + min(80, int(80 * index / max(len(items), 1))),
                "message": f"正在打包原始文件 {index}/{len(items)}",
            },
        )
    counts = {"items": len(items), "files": file_count}
    manifest_base["counts"] = counts
    return counts


async def _write_csv_package(
    writer: ArchiveWriter,
    *,
    job_id: str,
    user_id: str,
    items: list[Any],
    session: Any,
    store: Any,
    is_postgres: bool,
    options: dict[str, Any],
    manifest_base: dict[str, Any],
) -> dict[str, int]:
    include_disabled = bool(options.get("includeDisabledChunks", True))
    include_qa = bool(options.get("includeQA", True))
    items_sink = writer.open_entry("data/items.csv")
    chunks_sink = writer.open_entry("data/chunks.csv")
    qa_sink = writer.open_entry("data/qa.csv") if include_qa else None
    chunk_count = 0
    qa_count = 0
    try:
        items_sink.write_text(_csv_line(["sourceItemId", "name", "format", "tags", "sizeBytes", "indexStatus"]))
        chunks_sink.write_text(_csv_line(["sourceItemId", "position", "kind", "text", "tags", "enabled"]))
        if qa_sink is not None:
            qa_sink.write_text(_csv_line(["sourceItemId", "position", "question", "answer"]))
        for item in items:
            items_sink.write_text(
                _csv_line(
                    [
                        item.id,
                        item.name,
                        item.format or "",
                        ",".join(item.tags or []),
                        int(item.size_bytes or 0),
                        item.index_status,
                    ]
                )
            )
        for item_index, item in enumerate(items, start=1):
            await _check_cancelled(job_id)
            seq = 0
            async for chunk in _iter_item_chunks(
                session,
                store,
                item_id=item.id,
                user_id=user_id,
                include_disabled=include_disabled,
                is_postgres=is_postgres,
            ):
                record = _chunk_record(item, chunk, seq)
                chunks_sink.write_text(
                    _csv_line(
                        [
                            record["sourceItemId"],
                            record["position"],
                            record["kind"],
                            record["text"],
                            ",".join(record["tags"]),
                            record["enabled"],
                        ]
                    )
                )
                chunk_count += 1
                if qa_sink is not None:
                    qa_row = _qa_record(item, chunk, seq)
                    if qa_row is not None:
                        qa_sink.write_text(
                            _csv_line(
                                [
                                    qa_row["sourceItemId"],
                                    qa_row["position"],
                                    qa_row["question"],
                                    qa_row["answer"],
                                ]
                            )
                        )
                        qa_count += 1
                seq += 1
            await update_export_job(
                job_id,
                progress={
                    "stage": "packing",
                    "percentage": 10 + min(80, int(80 * item_index / max(len(items), 1))),
                    "message": f"正在导出表格 {item_index}/{len(items)}",
                    "itemsDone": item_index,
                    "itemsTotal": len(items),
                    "chunksDone": chunk_count,
                },
            )
    finally:
        items_sink.close()
        chunks_sink.close()
        if qa_sink is not None:
            qa_sink.close()
    counts = {"items": len(items), "chunks": chunk_count, "qa": qa_count}
    manifest_base["counts"] = counts
    return counts


async def run_export_job(job_id: str) -> dict[str, Any]:
    """执行导出任务；返回结果摘要。异常会被持久化为 failed 后重新抛出。"""
    job = await get_export_job(job_id)
    if job is None:
        raise ValueError(f"export job {job_id} not found")
    if job["status"] in {"ready", "failed", "cancelled", "expired", "deleted"}:
        return {"jobId": job_id, "status": job["status"]}

    user_id = job["userId"]
    kb_id = job["knowledgeBaseId"]
    preset = job["preset"] if job["preset"] in EXPORT_PRESETS else PRESET_ARCHIVE
    options = normalize_export_options(preset, job.get("options"))
    started_at = datetime.now(UTC)
    await update_export_job(
        job_id,
        status="running",
        started_at=started_at,
        progress={"stage": "preparing", "percentage": 5, "message": "准备导出快照"},
    )

    final_path = export_artifact_path(job_id)
    writer: ArchiveWriter | None = None
    try:
        from core.infra.database import (
            get_async_engine,
            get_session_factory,
        )
        from orm import (
            KnowledgeBaseDB,
            KnowledgeItemDB,
        )
        from rag.rag_store import PgVectorStore
        from sqlalchemy import select
        from sqlalchemy import text as sa_text

        factory = get_session_factory()
        is_postgres = get_async_engine().dialect.name == "postgresql"
        store = PgVectorStore()
        async with factory() as session:
            if is_postgres:
                # 一致快照：条目元数据与分块来自同一事务时间点，避免导出中途编辑拼出混合版本。
                await session.execute(
                    sa_text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
                )
            kb = (
                await session.execute(
                    select(KnowledgeBaseDB).where(
                        KnowledgeBaseDB.id == kb_id,
                        KnowledgeBaseDB.user_id == user_id,
                    )
                )
            ).scalar_one_or_none()
            if kb is None:
                raise PackageError("KB_NOT_FOUND", "知识库不存在或无权访问")

            stmt = select(KnowledgeItemDB).where(
                KnowledgeItemDB.user_id == user_id,
                KnowledgeItemDB.knowledge_base_id == kb_id,
            )
            stmt = stmt.order_by(KnowledgeItemDB.created_at.asc(), KnowledgeItemDB.id.asc())
            items = list((await session.execute(stmt)).scalars().all())
            if not options["includeFailedItems"]:
                items = [
                    item
                    for item in items
                    if getattr(item, "index_status", "pending") != "failed"
                ]

            exported_at = started_at.isoformat()
            manifest_base: dict[str, Any] = {
                "schemaVersion": SCHEMA_VERSION,
                "packageType": {
                    PRESET_ARCHIVE: PACKAGE_TYPE_ARCHIVE,
                    PRESET_ORIGINALS: PACKAGE_TYPE_ORIGINALS,
                    PRESET_CSV: PACKAGE_TYPE_CSV,
                }[preset],
                "exportId": job_id,
                "exportedAt": exported_at,
                "source": {"app": "ragbase", "version": "0.1.0"},
                "knowledgeBase": {
                    "name": kb.name,
                    "description": kb.description or "",
                    "embedModel": getattr(kb, "embed_model", None),
                    "parserConfig": sanitize_parser_config(
                        getattr(kb, "parser_config", None)
                    ),
                },
                "options": options,
                "counts": {},
                "compatibility": {
                    "minReaderVersion": "1.0.0",
                    "exportedBy": "ragbase",
                },
                "extensions": {},
            }

            writer = ArchiveWriter(final_path)
            if preset == PRESET_ARCHIVE:
                counts = await _write_archive_package(
                    writer,
                    job_id=job_id,
                    user_id=user_id,
                    kb=kb,
                    items=items,
                    session=session,
                    store=store,
                    is_postgres=is_postgres,
                    options=options,
                    manifest_base=manifest_base,
                )
            elif preset == PRESET_ORIGINALS:
                counts = await _write_originals_package(
                    writer, job_id=job_id, items=items, manifest_base=manifest_base
                )
            else:
                counts = await _write_csv_package(
                    writer,
                    job_id=job_id,
                    user_id=user_id,
                    items=items,
                    session=session,
                    store=store,
                    is_postgres=is_postgres,
                    options=options,
                    manifest_base=manifest_base,
                )

            await _check_cancelled(job_id)
            await update_export_job(
                job_id,
                progress={"stage": "finalizing", "percentage": 96, "message": "写入校验和"},
            )
            artifact_sha = writer.finalize(manifest_base)
            writer = None

        completed_at = datetime.now(UTC)
        expires_at = completed_at + timedelta(hours=EXPORT_TTL_HOURS)
        artifact_size = final_path.stat().st_size
        await update_export_job(
            job_id,
            status="ready",
            artifact_path=str(final_path),
            artifact_sha256=artifact_sha,
            artifact_size=artifact_size,
            counts=counts,
            completed_at=completed_at,
            expires_at=expires_at,
            progress={
                "stage": "ready",
                "percentage": 100,
                "message": "导出完成，可下载",
            },
        )
        return {
            "jobId": job_id,
            "status": "ready",
            "counts": counts,
            "sizeBytes": artifact_size,
        }
    except JobCancelledError:
        if writer is not None:
            writer.abort()
        final_path.unlink(missing_ok=True)
        await update_export_job(
            job_id,
            status="cancelled",
            progress={"stage": "cancelled", "percentage": 0, "message": "导出已取消"},
        )
        return {"jobId": job_id, "status": "cancelled"}
    except Exception as exc:
        if writer is not None:
            writer.abort()
        final_path.unlink(missing_ok=True)
        message = getattr(exc, "message", None) or str(exc) or type(exc).__name__
        logger.exception("kb export failed | job=%s", job_id)
        await update_export_job(
            job_id,
            status="failed",
            error=message[:1000],
            completed_at=datetime.now(UTC),
            progress={
                "stage": "failed",
                "percentage": 0,
                "message": f"导出失败：{message[:300]}",
            },
        )
        raise


__all__ = [
    "JobCancelledError",
    "normalize_export_options",
    "run_export_job",
    "sanitize_parser_config",
]
