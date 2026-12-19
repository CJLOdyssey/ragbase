"""定期重建索引扫描 —— 捕获索引完成后在磁盘上发生变化的文件。

Celery beat 每隔几分钟运行一次：若已索引资源的文件 mtime 晚于其
updated_at 记录，说明文件在外部被替换/编辑，其分块已过期；
未索引的资源（首次尝试失败）则被重试。
"""

from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from core.infra.logging_config import get_logger

from .index_knowledge_item import is_index_in_flight

logger = get_logger(__name__)


async def _reindex_sweep() -> dict[str, int]:
    from core.infra.database import get_session_factory
    from orm import KnowledgeItemDB
    from repository.knowledge_items import (
        INDEX_SWEEP_MAX_ATTEMPTS,
        prepare_knowledge_item_index_retry,
        set_knowledge_item_index_result,
    )
    from sqlalchemy import select

    factory = get_session_factory()
    async with factory() as session:
        # Column projection only: never load full entities per knowledge_item.
        rows = (
            await session.execute(
                select(
                    KnowledgeItemDB.id,
                    KnowledgeItemDB.user_id,
                    KnowledgeItemDB.storage_path,
                    KnowledgeItemDB.indexed,
                    KnowledgeItemDB.knowledge_base_id,
                    KnowledgeItemDB.updated_at,
                    KnowledgeItemDB.created_at,
                    KnowledgeItemDB.index_retry_count,
                    KnowledgeItemDB.index_next_retry_at,
                    KnowledgeItemDB.parse_config,
                    KnowledgeItemDB.chunk_origin,
                )
            )
        ).all()

    queued = 0
    now = datetime.now(UTC)
    for row in rows:
        # 跳过未绑定知识库的知识条目——遵守向量写入不变量。
        if not row.knowledge_base_id:
            continue
        is_imported_chunks = getattr(row, "chunk_origin", "parsed") == "imported"
        file_changed = False
        if not is_imported_chunks:
            path = Path(row.storage_path)
            if not path.exists():
                continue
            mtime = datetime.fromtimestamp(path.stat().st_mtime, tz=UTC)
            indexed_at = row.updated_at or row.created_at
            file_changed = bool(row.indexed) and mtime > indexed_at
        # 恢复导入条目没有「磁盘原件 mtime」概念，只对失败条目按退避重试嵌入。
        failed_retry = not row.indexed
        if not file_changed and not failed_retry:
            continue
        if failed_retry:
            # 失败条目指数退避 + 次数上限：永久故障不再每 5 分钟无限重跑。
            attempts = getattr(row, "index_retry_count", 0) or 0
            if isinstance(attempts, int) and attempts >= INDEX_SWEEP_MAX_ATTEMPTS:
                continue
            next_retry = getattr(row, "index_next_retry_at", None)
            if isinstance(next_retry, datetime):
                if next_retry.tzinfo is None:
                    next_retry = next_retry.replace(tzinfo=UTC)
                if next_retry > now:
                    continue
        # 并发防重：已有索引任务在飞的知识条目不入队，避免重复 embedding。
        if await is_index_in_flight(row.id):
            continue
        from tasks.registry import index_knowledge_item

        # 透传条目自身的参数快照，保证重建与首次导入使用同一套解析参数。
        overrides = getattr(row, "parse_config", None)
        if not isinstance(overrides, dict) or not overrides:
            overrides = None
        # 入队前先持久化 queued，列表页无需内存状态即可恢复轮询。
        await prepare_knowledge_item_index_retry(row.id)
        try:
            if overrides:
                index_knowledge_item.delay(row.id, row.user_id, overrides)
            else:
                index_knowledge_item.delay(row.id, row.user_id)
        except Exception:  # noqa: BLE001 — 单条入队失败不拖垮整轮扫描
            logger.exception("reindex sweep: enqueue failed | id=%s", row.id)
            await set_knowledge_item_index_result(
                row.id, False, "索引任务排队失败，请稍后重试"
            )
            continue
        queued += 1
    return {"queued": queued}


def run_reindex_sweep() -> dict[str, Any]:
    """Celery 任务包装器的同步入口点。"""
    import asyncio

    return asyncio.run(_reindex_sweep())
