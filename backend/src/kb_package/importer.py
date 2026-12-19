"""知识库归档导入：预检规划、冲突策略、分块恢复/重新解析与断点重试。"""

from __future__ import annotations

import asyncio
import hashlib
import json
import os
import re
import time
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from core.infra.logging_config import get_logger
from repository.kb_transfer_jobs import (
    find_item_by_external_id,
    find_items_by_external_ids,
    get_import_job,
    get_import_job_row,
    list_item_maps,
    update_import_job,
    upsert_item_map,
)

from kb_package.archive import (
    PackageError,
    extract_entry_to_path,
    iter_jsonl,
    verify_archive,
)
from kb_package.format import IMPORT_TTL_HOURS
from kb_package.paths import import_errors_path, is_expired

logger = get_logger(__name__)

CONFLICT_POLICIES = {"skip", "overwrite", "create_copy"}
IMPORT_MODES = {"auto", "restore_chunks", "reparse"}
_ASSET_PATH_RE = re.compile(r"^assets/([0-9a-f]{2})/([0-9a-f]{64})$")
_ITEM_ID_LIMIT = 128


class JobCancelledError(Exception):
    """导入任务在运行中被取消。"""


def external_id_for(export_id: str, source_item_id: str) -> str:
    raw = f"ragbase-export:{export_id}:{source_item_id}"
    if len(raw) <= 200:
        return raw
    digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()[:32]
    return f"ragbase-export:{digest}"


def _sanitize_item_name(name: Any) -> str:
    text = str(name or "").strip()
    return (text or "未命名文档")[:200]


def _safe_storage_filename(name: str, fmt: str | None) -> str:
    base = re.sub(r"[\\/:*?\"<>|\x00-\x1f]", "_", name).strip()[:100] or "document"
    suffix = f".{fmt}" if fmt and not base.lower().endswith(f".{fmt.lower()}") else ""
    return f"{uuid.uuid4().hex}_{base}{suffix}"


def _knowledge_item_upload_dir() -> Path:
    root = Path(
        os.environ.get("UPLOAD_DIR", str(Path(__file__).resolve().parents[1] / "uploads"))
    )
    path = root / "knowledge_items"
    path.mkdir(parents=True, exist_ok=True)
    return path


def _parse_items(package_path: Path, entries: set[str]) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    seen: set[str] = set()
    for raw in iter_jsonl(package_path, "data/items.jsonl"):
        source_id = raw.get("sourceItemId")
        if not isinstance(source_id, str) or not source_id.strip() or len(source_id) > _ITEM_ID_LIMIT:
            raise PackageError("INVALID_ITEM", "items.jsonl 存在非法 sourceItemId")
        if source_id in seen:
            raise PackageError("DUPLICATE_ITEM_ID", f"items.jsonl sourceItemId 重复：{source_id}")
        seen.add(source_id)
        name = _sanitize_item_name(raw.get("name"))
        asset_path = raw.get("assetPath")
        if asset_path is not None:
            if not isinstance(asset_path, str) or not _ASSET_PATH_RE.match(asset_path):
                raise PackageError("UNSAFE_ASSET_PATH", f"条目 {source_id} 的 assetPath 非法")
            if asset_path not in entries:
                raise PackageError("MISSING_ASSET_REF", f"条目 {source_id} 引用的资产不存在：{asset_path}")
        content_hash = raw.get("contentHash")
        if content_hash is not None and not isinstance(content_hash, str):
            raise PackageError("INVALID_ITEM", f"条目 {source_id} 的 contentHash 非法")
        parse_config = raw.get("parseConfig")
        if parse_config is not None and not isinstance(parse_config, dict):
            raise PackageError("INVALID_ITEM", f"条目 {source_id} 的 parseConfig 非法")
        tags_raw = raw.get("tags")
        tags = [str(tag).strip() for tag in tags_raw] if isinstance(tags_raw, list) else []
        items.append(
            {
                "sourceItemId": source_id,
                "name": name,
                "format": raw.get("format") if isinstance(raw.get("format"), str) else None,
                "knowledgeItemType": (
                    raw.get("knowledgeItemType")
                    if isinstance(raw.get("knowledgeItemType"), str)
                    else "document"
                ),
                "sizeBytes": int(raw.get("sizeBytes") or 0),
                "source": raw.get("source") if raw.get("source") in {"upload", "url"} else "upload",
                "tags": tags[:20],
                "parseConfig": parse_config,
                "rawTextLength": (
                    raw.get("rawTextLength")
                    if isinstance(raw.get("rawTextLength"), int)
                    else None
                ),
                "assetPath": asset_path,
                "contentHash": content_hash,
            }
        )
        if len(items) > 50_000:
            raise PackageError("TOO_MANY_ITEMS", "归档包含的知识条目数超过导入上限")
    return items


def _resolve_available_embed_models(user_models: list[Any]) -> list[str]:
    from routers.models import embedding_model_ids

    return list(embedding_model_ids(user_models))


async def plan_import(
    job_id: str,
    user_id: str,
    *,
    target_kb_id: str | None = None,
    conflict_policy: str = "skip",
    mode: str = "auto",
) -> dict[str, Any]:
    """预检归档包并生成导入计划；不修改任何知识库内容。"""
    if conflict_policy not in CONFLICT_POLICIES:
        raise PackageError("INVALID_CONFLICT_POLICY", "不支持的冲突策略")
    if mode not in IMPORT_MODES:
        raise PackageError("INVALID_MODE", "不支持的导入模式")
    job_row = await get_import_job_row(job_id)
    if job_row is None or job_row["userId"] != user_id:
        raise PackageError("IMPORT_NOT_FOUND", "导入任务不存在或无权访问")
    if job_row["status"] not in {"uploaded", "planned"}:
        raise PackageError("INVALID_JOB_STATE", "当前导入任务状态不可预检")
    if is_expired(job_row.get("expiresAt")):
        raise PackageError("IMPORT_EXPIRED", "导入任务已过期，请重新上传归档包")
    package_path = Path(job_row["packagePath"])
    await update_import_job(
        job_id,
        status="preflighting",
        progress={"stage": "preflighting", "percentage": 10, "message": "正在校验归档包"},
    )
    try:
        info = await asyncio.to_thread(verify_archive, package_path)
        manifest = info["manifest"]
        package_kb = info["knowledgeBase"]
        entries = set(info["entries"])
        items = await asyncio.to_thread(_parse_items, package_path, entries)
        if not items and int((manifest.get("counts") or {}).get("items") or 0) != 0:
            raise PackageError("INVALID_PACKAGE", "items.jsonl 条目数与 manifest 不一致")

        from repository.knowledge_bases import get_kb
        from routers.models import get_user_models

        from kb_package.exporter import sanitize_parser_config

        warnings: list[dict[str, str]] = []
        conflicts: list[dict[str, Any]] = []
        target_kb = None
        if target_kb_id:
            target_kb = await get_kb(target_kb_id, user_id)
            if target_kb is None:
                raise PackageError("KB_NOT_FOUND", "目标知识库不存在或无权访问")

        models = await get_user_models(user_id)
        available_models = _resolve_available_embed_models(models)
        manifest_embed = package_kb.get("embedModel") if isinstance(package_kb.get("embedModel"), str) else None
        if target_kb is not None:
            resolved_embed = getattr(target_kb, "embed_model", None)
            if not resolved_embed:
                resolved_embed = manifest_embed if manifest_embed in available_models else (
                    available_models[0] if available_models else None
                )
        else:
            if manifest_embed in available_models:
                resolved_embed = manifest_embed
            elif available_models:
                resolved_embed = available_models[0]
            else:
                resolved_embed = None
            if resolved_embed and manifest_embed and resolved_embed != manifest_embed:
                warnings.append(
                    {
                        "code": "EMBED_MODEL_FALLBACK",
                        "message": (
            f"归档绑定模型「{manifest_embed}」不可用，"
            f"将使用「{resolved_embed}」并在导入后重新嵌入"
        ),
                    }
                )
        if not resolved_embed:
            raise PackageError(
                "NO_EMBED_MODEL",
                "未配置可用的嵌入模型，无法完成归档导入后的向量嵌入，请先在模型管理中配置嵌入模型",
            )

        counts = manifest.get("counts") if isinstance(manifest.get("counts"), dict) else {}
        total_chunks = int(counts.get("chunks") or 0)
        all_have_assets = all(item.get("assetPath") for item in items)
        available_modes: list[str] = []
        if total_chunks > 0:
            available_modes.append("restore_chunks")
        if items:
            available_modes.append("reparse")
        if not available_modes:
            raise PackageError("NO_IMPORT_MODE", "归档包既没有分块也没有完整原件，无法导入")
        default_mode = "restore_chunks" if "restore_chunks" in available_modes else "reparse"
        if mode != "auto" and mode not in available_modes:
            raise PackageError("MODE_UNAVAILABLE", f"当前归档包不支持导入模式 {mode}")
        if not all_have_assets and ("restore_chunks" not in available_modes or mode == "reparse"):
            warnings.append(
                {
                    "code": "REPARSE_MISSING_ASSETS",
                    "message": "部分条目缺少原始文件，重新解析模式会逐条失败，建议使用恢复分块",
                }
            )
        if not all_have_assets and total_chunks > 0:
            warnings.append(
                {
                    "code": "NO_ORIGINALS_PACKAGE",
                    "message": "归档包未包含全部原始文件，只能恢复分块；后续导出将缺少原件",
                }
            )
        if (manifest.get("extensions") or {}):
            warnings.append(
                {
                    "code": "EXTENSIONS_PRESERVED",
                    "message": "归档包包含当前版本不认识的扩展字段，已保留在导入计划中",
                }
            )
        schema_version = str(manifest.get("schemaVersion") or "1.0.0")
        parts = schema_version.split("-", 1)[0].split(".")
        if len(parts) == 3 and parts[0] == "1" and int(parts[1]) > 0:
            warnings.append(
                {
                    "code": "NEWER_MINOR_VERSION",
                    "message": f"归档包使用较新的次版本 {schema_version}，将按兼容模式导入",
                }
            )
        if target_kb is not None:
            package_parser = sanitize_parser_config(package_kb.get("parserConfig"))
            target_parser = sanitize_parser_config(getattr(target_kb, "parser_config", None))
            if package_parser and package_parser != target_parser:
                warnings.append(
                    {
                        "code": "PARSER_CONFIG_DIFFERENT",
                        "message": "归档解析配置与目标知识库不同；恢复分块保留归档分块，重新解析沿用条目参数",
                    }
                )
            if getattr(target_kb, "embed_model", None) and manifest_embed and target_kb.embed_model != manifest_embed:
                warnings.append(
                    {
                        "code": "EMBED_MODEL_CHANGED",
                        "message": f"目标知识库使用「{target_kb.embed_model}」，导入后将按该模型重新嵌入",
                    }
                )

        if target_kb_id and items:
            ext_ids = [external_id_for(str(manifest["exportId"]), item["sourceItemId"]) for item in items]
            existing = await find_items_by_external_ids(user_id, target_kb_id, ext_ids)
            for item in items:
                ext = external_id_for(str(manifest["exportId"]), item["sourceItemId"])
                hit = existing.get(ext)
                if hit:
                    conflicts.append(
                        {
                            "sourceItemId": item["sourceItemId"],
                            "existingItemId": hit["id"],
                            "existingName": hit["name"],
                            "newName": item["name"],
                            "reason": "external_id",
                        }
                    )
        plan = {
            "exportId": str(manifest["exportId"]),
            "schemaVersion": schema_version,
            "packageType": manifest.get("packageType"),
            "exportedAt": manifest.get("exportedAt"),
            "source": manifest.get("source") or {},
            "knowledgeBase": {
                "name": str(package_kb.get("name") or "导入的知识库"),
                "description": str(package_kb.get("description") or ""),
                "embedModel": manifest_embed,
                "parserConfig": sanitize_parser_config(package_kb.get("parserConfig")),
            },
            "counts": {
                "items": len(items),
                "chunks": total_chunks,
                "qa": int(counts.get("qa") or 0),
                "assets": int(counts.get("assets") or 0),
            },
            "options": manifest.get("options") or {},
            "extensions": manifest.get("extensions") or {},
            "items": [
                {
                    "sourceItemId": item["sourceItemId"],
                    "name": item["name"],
                    "format": item["format"],
                    "hasAsset": bool(item.get("assetPath")),
                    "source": item["source"],
                    "tags": item["tags"],
                }
                for item in items
            ],
            "conflicts": conflicts,
            "warnings": warnings,
            "availableModes": available_modes,
            "defaultMode": default_mode,
            "requestedMode": mode,
            "resolvedEmbedModel": resolved_embed,
            "targetKbId": target_kb_id,
            "conflictPolicy": conflict_policy,
            "checkedAt": datetime.now(UTC).isoformat(),
        }
        expires_at = datetime.now(UTC) + timedelta(hours=IMPORT_TTL_HOURS)
        updated = await update_import_job(
            job_id,
            status="planned",
            plan=plan,
            options={
                "targetKbId": target_kb_id,
                "conflictPolicy": conflict_policy,
                "mode": mode,
                "itemOverrides": {},
            },
            expires_at=expires_at,
            progress={"stage": "planned", "percentage": 30, "message": "预检完成，等待确认导入"},
        )
        assert updated is not None
        return updated
    except Exception as exc:
        # 预检失败回到 uploaded，允许用户重新预检或删除任务。
        message = getattr(exc, "message", None) or str(exc) or type(exc).__name__
        await update_import_job(
            job_id,
            status="uploaded" if not isinstance(exc, PackageError) or exc.code not in {"IMPORT_EXPIRED"} else "expired",
            error=message[:1000],
            progress={"stage": "preflight_failed", "percentage": 0, "message": message[:300]},
        )
        raise


async def _write_error_line(handle: Any, payload: dict[str, Any]) -> None:
    handle.write(json.dumps(payload, ensure_ascii=False, default=str) + "\n")
    handle.flush()


def _staged_chunk_row(
    target_item_id: str,
    item: dict[str, Any],
    chunk: dict[str, Any],
    index: int,
    source_item_id: str,
) -> dict[str, Any]:
    source_chunk_id = str(chunk.get("sourceChunkId") or "")
    position = chunk.get("position")
    if not isinstance(position, int):
        position = index
    metadata = dict(chunk.get("metadata") or {})
    metadata.update(
        {
            "knowledge_item_id": target_item_id,
            "knowledge_item_name": item["name"],
            "knowledge_item_name_imported": item["name"],
            "chunk_index": position,
            "source_chunk_id": source_chunk_id or None,
            "source_item_id": source_item_id,
        }
    )
    tags = chunk.get("tags")
    tag_list = [str(t) for t in tags] if isinstance(tags, list) else []
    chunk_id = "imp_" + hashlib.sha256(
        f"{target_item_id}:{source_chunk_id}:{position}:{index}".encode()
    ).hexdigest()[:32]
    return {
        "id": chunk_id,
        "session_id": f"knowledge_item:{target_item_id}",
        "run_id": None,
        "text": str(chunk.get("text") or ""),
        "tags": tag_list,
        "metadata": metadata,
        "enabled": bool(chunk.get("enabled", True)),
    }


def _read_chunks_until_next(
    chunk_iter: Any,
    lookahead: dict[str, Any] | None,
    item_id: str,
    processed: set[str],
    *,
    collect: bool,
) -> tuple[list[dict[str, Any]], dict[str, Any] | None]:
    collected: list[dict[str, Any]] = []
    while lookahead is not None:
        sid = lookahead.get("sourceItemId")
        if sid == item_id:
            if collect:
                collected.append(lookahead)
            lookahead = next(chunk_iter, None)
            continue
        if sid in processed:
            raise PackageError("INVALID_PACKAGE", "chunks.jsonl 条目顺序与 items.jsonl 不一致")
        break
    return collected, lookahead


async def _copy_asset(
    package_path: Path,
    asset_path: str,
    content_hash: str | None,
    item_name: str,
    fmt: str | None,
) -> tuple[Path, int]:
    dest = _knowledge_item_upload_dir() / _safe_storage_filename(item_name, fmt)
    expected = content_hash or _ASSET_PATH_RE.match(asset_path).group(2)  # type: ignore[union-attr]
    try:
        size, _ = await asyncio.to_thread(
            extract_entry_to_path, package_path, asset_path, dest, expected_sha256=expected
        )
    except Exception:
        dest.unlink(missing_ok=True)
        raise
    return dest, size


async def _retry_failed_items(job_row: dict[str, Any]) -> dict[str, Any]:
    job_id = job_row["id"]
    user_id = job_row["userId"]
    started = time.monotonic()
    maps = await list_item_maps(job_id)
    failed_maps = [m for m in maps if m["status"] == "failed"]
    if not failed_maps:
        return {"jobId": job_id, "status": job_row["status"]}
    await update_import_job(
        job_id,
        status="reindexing",
        progress={"stage": "reindexing", "percentage": 20, "message": "正在重试失败条目"},
    )
    from repository.knowledge_items import get_knowledge_item_for_user
    from tasks.index_knowledge_item import _index_knowledge_item

    errors: list[dict[str, Any]] = []
    for idx, row in enumerate(failed_maps, start=1):
        job_now = await get_import_job(job_id, user_id)
        if job_now is None or job_now["status"] == "cancelled":
            await update_import_job(
                job_id,
                status="cancelled",
                progress={"stage": "cancelled", "percentage": 0, "message": "导入已取消"},
            )
            return {"jobId": job_id, "status": "cancelled"}
        target_id = row.get("targetItemId")
        if not target_id:
            errors.append(
                {
                    "sourceItemId": row["sourceItemId"],
                    "stage": "retry",
                    "message": "内容尚未写入，请重新导入归档包",
                }
            )
            continue
        item = await get_knowledge_item_for_user(target_id, user_id)
        if item is None:
            errors.append(
                {
                    "sourceItemId": row["sourceItemId"],
                    "stage": "retry",
                    "message": "目标条目已不存在，无法重试",
                }
            )
            continue
        try:
            reuse = getattr(item, "chunk_origin", "parsed") == "imported"
            result = await _index_knowledge_item(
                target_id,
                user_id,
                getattr(item, "parse_config", None),
                reuse,
            )
            if result.get("skipped"):
                raise RuntimeError("索引任务正在运行，请稍后重试")
            await upsert_item_map(
                job_id,
                row["sourceItemId"],
                target_item_id=target_id,
                action=row["action"] if row["action"] in {"created", "overwritten"} else "overwritten",
                status="success",
                error=None,
            )
        except Exception as exc:  # noqa: BLE001 — 单条重试失败不中断其他条目
            message = (str(exc).strip().splitlines()[0] if str(exc).strip() else type(exc).__name__)[:500]
            await upsert_item_map(
                job_id,
                row["sourceItemId"],
                target_item_id=target_id,
                action=row["action"],
                status="failed",
                error=message,
            )
            errors.append({"sourceItemId": row["sourceItemId"], "stage": "retry", "message": message})
        await update_import_job(
            job_id,
            progress={
                "stage": "reindexing",
                "percentage": 20 + int(75 * idx / max(len(failed_maps), 1)),
                "message": f"正在重试失败条目 {idx}/{len(failed_maps)}",
            },
        )

    fresh_maps = await list_item_maps(job_id)
    counts = {"created": 0, "overwritten": 0, "skipped": 0, "failed": 0, "total": len(fresh_maps)}
    for m in fresh_maps:
        if m["status"] == "failed":
            counts["failed"] += 1
        elif m["action"] == "skipped":
            counts["skipped"] += 1
        elif m["action"] == "overwritten":
            counts["overwritten"] += 1
        elif m["action"] == "created":
            counts["created"] += 1
    success = counts["created"] + counts["overwritten"] + counts["skipped"]
    status = "completed" if counts["failed"] == 0 else ("failed" if success == 0 else "partial_failed")
    errors_file = import_errors_path(job_id)
    if errors:
        with errors_file.open("a", encoding="utf-8") as handle:
            for error in errors:
                await _write_error_line(handle, error)
    summary = {
        **counts,
        "targetKbId": job_row.get("targetKbId"),
        "durationMs": int((time.monotonic() - started) * 1000),
        "retried": True,
    }
    await update_import_job(
        job_id,
        status=status,
        summary=summary,
        completed_at=datetime.now(UTC),
        progress={
            "stage": status,
            "percentage": 100,
            "message": "重试完成" if status == "completed" else f"重试完成，仍有 {counts['failed']} 条失败",
        },
    )
    return {"jobId": job_id, "status": status, "summary": summary}


async def run_import_job(job_id: str, retry_failed: bool = False) -> dict[str, Any]:
    """执行导入任务：写入内容 → 恢复/重新解析 → 嵌入 → 汇总错误报告。"""
    job_row = await get_import_job_row(job_id)
    if job_row is None:
        raise ValueError(f"import job {job_id} not found")
    if job_row["status"] in {"cancelled", "expired", "completed"}:
        return {"jobId": job_id, "status": job_row["status"]}
    if retry_failed:
        return await _retry_failed_items(job_row)

    user_id = job_row["userId"]
    package_path = Path(job_row["packagePath"])
    options = job_row.get("options") or {}
    plan = job_row.get("plan") or {}
    started = time.monotonic()
    await update_import_job(
        job_id,
        status="importing",
        started_at=datetime.now(UTC),
        error=None,
        progress={"stage": "importing", "percentage": 5, "message": "开始导入"},
    )

    errors_file = import_errors_path(job_id)
    errors_fp: Any | None = None
    counts = {"created": 0, "overwritten": 0, "skipped": 0, "failed": 0, "total": 0}
    try:
        info = await asyncio.to_thread(verify_archive, package_path)
        manifest = info["manifest"]
        package_kb = info["knowledgeBase"]
        entries = set(info["entries"])
        checksums = info["checksums"]
        items = await asyncio.to_thread(_parse_items, package_path, entries)
        counts["total"] = len(items)
        if not items:
            raise PackageError("EMPTY_PACKAGE", "归档包中没有可导入的知识条目")

        from rag.rag_store import PgVectorStore
        from repository.knowledge_bases import create_kb, get_kb
        from repository.knowledge_items import (
            create_knowledge_item,
            update_knowledge_item_for_import,
        )
        from tasks.index_knowledge_item import _index_knowledge_item

        from kb_package.exporter import sanitize_parser_config

        export_id = str(manifest["exportId"])
        mode = str(options.get("mode") or "auto")
        package_counts = manifest.get("counts") or {}
        total_chunks = int(package_counts.get("chunks") or 0)
        if mode in {"auto", ""}:
            mode = "restore_chunks" if total_chunks > 0 else "reparse"
        if mode == "restore_chunks" and total_chunks <= 0:
            raise PackageError("EMPTY_CHUNKS", "归档包不包含分块，无法使用恢复分块模式")
        conflict_policy = str(options.get("conflictPolicy") or "skip")
        if conflict_policy not in CONFLICT_POLICIES:
            conflict_policy = "skip"
        item_overrides = options.get("itemOverrides") or {}
        if not isinstance(item_overrides, dict):
            item_overrides = {}

        target_kb_id = job_row.get("targetKbId") or options.get("targetKbId")
        target_kb = await get_kb(target_kb_id, user_id) if target_kb_id else None
        if target_kb_id and target_kb is None:
            raise PackageError("KB_NOT_FOUND", "目标知识库不存在或已被删除")
        if target_kb is None:
            manifest_embed = (
                package_kb.get("embedModel")
                if isinstance(package_kb.get("embedModel"), str)
                else None
            )
            resolved_embed = (
                plan.get("resolvedEmbedModel")
                or manifest_embed
                or getattr(target_kb, "embed_model", None)
            )
            if not resolved_embed:
                raise PackageError("NO_EMBED_MODEL", "缺少可用的嵌入模型")
            target_kb = await create_kb(
                user_id,
                str(package_kb.get("name") or "导入的知识库")[:256],
                str(package_kb.get("description") or "")[:10000],
                embed_model=resolved_embed,
                parser_config=sanitize_parser_config(package_kb.get("parserConfig")) or None,
            )
            target_kb_id = target_kb.id
            await update_import_job(job_id, target_kb_id=target_kb.id)
        assert target_kb_id is not None

        target_parser_config = sanitize_parser_config(getattr(target_kb, "parser_config", None)) or None
        store = PgVectorStore()
        chunk_iter = iter(
            iter_jsonl(
                package_path,
                "data/chunks.jsonl",
                verify_checksum=checksums.get("data/chunks.jsonl"),
            )
        )
        lookahead: dict[str, Any] | None = next(chunk_iter, None)
        processed: set[str] = set()
        errors_fp = errors_file.open("w", encoding="utf-8")

        for item_index, item in enumerate(items, start=1):
            job_now = await get_import_job(job_id, user_id)
            if job_now is None or job_now["status"] == "cancelled":
                raise JobCancelledError()
            source_id = item["sourceItemId"]
            item_name = item["name"]
            ext_id = external_id_for(export_id, source_id)
            override = item_overrides.get(source_id)
            existing = await find_item_by_external_id(user_id, target_kb_id, ext_id)
            if override == "skip":
                action = "skipped"
            elif override == "create_copy":
                action = "create_copy"
            elif override == "overwrite" and existing is not None:
                action = "overwrite"
            elif existing is not None:
                if conflict_policy == "overwrite":
                    action = "overwrite"
                elif conflict_policy == "create_copy":
                    action = "create_copy"
                else:
                    action = "skipped"
            else:
                action = "create"

            should_restore = mode == "restore_chunks"
            target_id: str | None = None
            try:
                collected, lookahead = _read_chunks_until_next(
                    chunk_iter,
                    lookahead,
                    source_id,
                    processed,
                    collect=should_restore and action != "skipped",
                )
                if action == "skipped":
                    await upsert_item_map(
                        job_id,
                        source_id,
                        target_item_id=existing.id if existing is not None else None,
                        action="skipped",
                        status="success",
                    )
                    counts["skipped"] += 1
                else:
                    if mode == "reparse" and not item.get("assetPath"):
                        raise RuntimeError("缺少原始文件，无法重新解析；请改用恢复分块模式")
                    dest_path: Path | None = None
                    size_bytes = int(item.get("sizeBytes") or 0)
                    storage_path = ""
                    if item.get("assetPath"):
                        dest_path, copied_size = await _copy_asset(
                            package_path,
                            item["assetPath"],
                            item.get("contentHash"),
                            item_name,
                            item.get("format"),
                        )
                        storage_path = str(dest_path)
                        size_bytes = copied_size
                    parse_config = item.get("parseConfig") or target_parser_config
                    if isinstance(parse_config, dict) and not parse_config:
                        parse_config = None
                    chunk_origin = "imported" if should_restore else "parsed"
                    saved_external_id = None if action == "create_copy" else ext_id
                    display_name = item_name
                    if action == "create_copy" and existing is not None and existing.name == item_name:
                        display_name = f"{item_name} (副本)"
                    old_path: Path | None = None
                    if action == "overwrite" and existing is not None:
                        old_storage = getattr(existing, "storage_path", None)
                        if old_storage:
                            old_path = Path(old_storage)
                        updated = await update_knowledge_item_for_import(
                            existing.id,
                            user_id,
                            name=display_name,
                            format=item.get("format"),
                            size_bytes=size_bytes,
                            storage_path=storage_path,
                            source="upload",
                            external_id=saved_external_id,
                            chunk_origin=chunk_origin,
                            tags=list(item.get("tags") or []),
                            parse_config=parse_config,
                            raw_text_length=item.get("rawTextLength"),
                        )
                        if updated is None:
                            raise RuntimeError("目标条目不存在或无权更新")
                        target_id = updated.id
                        planned_action = "overwritten"
                    else:
                        created = await create_knowledge_item(
                            user_id,
                            display_name,
                            str(item.get("knowledgeItemType") or "document"),
                            size_bytes,
                            storage_path,
                            source="upload",
                            format=item.get("format"),
                            knowledge_base_id=target_kb_id,
                            external_id=saved_external_id,
                            chunk_origin=chunk_origin,
                            tags=list(item.get("tags") or []),
                            parse_config=parse_config,
                            raw_text_length=item.get("rawTextLength"),
                        )
                        target_id = created.id
                        planned_action = "created"

                    if should_restore:
                        if not collected:
                            raise RuntimeError("归档中该条目没有可恢复的分块")
                        staged_rows = [
                            _staged_chunk_row(target_id, item, chunk, idx, source_id)
                            for idx, chunk in enumerate(collected)
                        ]
                        await store.replace_knowledge_item_staged_chunks(
                            staged_rows, user_id=user_id, knowledge_item_id=target_id
                        )
                        if item.get("rawTextLength") is None:
                            raw_len = sum(len(row["text"]) for row in staged_rows)
                        else:
                            raw_len = int(item["rawTextLength"])
                        # 写入恢复后的原文长度并保持未嵌入状态，随后由索引任务补齐向量。
                        updated_len = await update_knowledge_item_for_import(
                            target_id,
                            user_id,
                            name=display_name,
                            format=item.get("format"),
                            size_bytes=size_bytes,
                            storage_path=storage_path,
                            source="upload",
                            external_id=saved_external_id,
                            chunk_origin=chunk_origin,
                            tags=list(item.get("tags") or []),
                            parse_config=parse_config,
                            raw_text_length=raw_len,
                        )
                        if updated_len is None:
                            raise RuntimeError("目标条目不存在或无权更新")
                        result = await _index_knowledge_item(
                            target_id, user_id, parse_config, True
                        )
                    else:
                        await store.clear_knowledge_item(target_id)
                        result = await _index_knowledge_item(
                            target_id, user_id, parse_config, False
                        )
                    if result.get("skipped"):
                        raise RuntimeError("索引任务正在运行，请稍后重试")
                    if action == "overwrite" and old_path is not None and old_path != dest_path:
                        try:
                            if old_path.is_file():
                                old_path.unlink()
                        except Exception:
                            logger.debug("cleanup old imported file skipped", exc_info=True)
                    await upsert_item_map(
                        job_id,
                        source_id,
                        target_item_id=target_id,
                        action=planned_action,
                        status="success",
                    )
                    counts[planned_action] += 1
            except Exception as exc:  # noqa: BLE001 — 单条失败不中断整次导入
                message = (
                    getattr(exc, "message", None)
                    or str(exc).strip().splitlines()[0]
                    if (getattr(exc, "message", None) or str(exc).strip())
                    else type(exc).__name__
                )[:500]
                await upsert_item_map(
                    job_id,
                    source_id,
                    target_item_id=target_id,
                    action="failed",
                    status="failed",
                    error=str(message),
                )
                assert errors_fp is not None
                await _write_error_line(
                    errors_fp,
                    {
                        "sourceItemId": source_id,
                        "name": item_name,
                        "stage": "import",
                        "message": message,
                    },
                )
                counts["failed"] += 1
            finally:
                processed.add(source_id)
                if item_index == len(items) or item_index % 5 == 0:
                    await update_import_job(
                        job_id,
                        progress={
                            "stage": "importing",
                            "percentage": 5 + int(85 * item_index / max(len(items), 1)),
                            "message": f"正在导入 {item_index}/{len(items)} 个条目",
                            "itemsDone": item_index,
                            "itemsTotal": len(items),
                        },
                    )

        # 必须完整消费 chunks.jsonl 以触发末尾校验和复核；仍有剩余即条目引用非法。
        if lookahead is not None:
            raise PackageError("INVALID_PACKAGE", "chunks.jsonl 包含未匹配或乱序的条目分块")
        if errors_fp is not None:
            errors_fp.close()
            errors_fp = None

        success_count = counts["created"] + counts["overwritten"] + counts["skipped"]
        if counts["failed"] == 0:
            status = "completed"
        elif success_count == 0:
            status = "failed"
        else:
            status = "partial_failed"
        summary = {
            **counts,
            "targetKbId": target_kb_id,
            "mode": mode,
            "conflictPolicy": conflict_policy,
            "durationMs": int((time.monotonic() - started) * 1000),
        }
        errors_path_value = str(errors_file) if counts["failed"] > 0 and errors_file.exists() else None
        if errors_path_value is None:
            errors_file.unlink(missing_ok=True)
        await update_import_job(
            job_id,
            status=status,
            summary=summary,
            errors_path=errors_path_value,
            completed_at=datetime.now(UTC),
            error=None if status != "failed" else "所有条目均导入失败，请查看错误报告",
            progress={
                "stage": status,
                "percentage": 100,
                "message": (
                    "导入完成"
                    if status == "completed"
                    else f"导入完成：成功 {success_count} 条，失败 {counts['failed']} 条"
                ),
            },
        )
        return {"jobId": job_id, "status": status, "summary": summary}
    except JobCancelledError:
        if errors_fp is not None:
            errors_fp.close()
        await update_import_job(
            job_id,
            status="cancelled",
            progress={"stage": "cancelled", "percentage": 0, "message": "导入已取消"},
        )
        return {"jobId": job_id, "status": "cancelled"}
    except Exception as exc:
        if errors_fp is not None:
            errors_fp.close()
        message = getattr(exc, "message", None) or str(exc) or type(exc).__name__
        logger.exception("kb import failed | job=%s", job_id)
        await update_import_job(
            job_id,
            status="failed",
            error=str(message)[:1000],
            completed_at=datetime.now(UTC),
            progress={"stage": "failed", "percentage": 0, "message": f"导入失败：{str(message)[:300]}"},
        )
        raise


__all__ = [
    "CONFLICT_POLICIES",
    "IMPORT_MODES",
    "JobCancelledError",
    "external_id_for",
    "plan_import",
    "run_import_job",
]
