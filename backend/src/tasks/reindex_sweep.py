"""定期重建索引扫描 —— 捕获索引完成后在磁盘上发生变化的文件。

Celery beat 每隔几分钟运行一次：若已索引资源的文件 mtime 晚于其
updated_at 记录，说明文件在外部被替换/编辑，其分块已过期；
未索引的资源（首次尝试失败）则被重试。
"""

from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from .index_knowledge_item import is_index_in_flight


async def _reindex_sweep() -> dict[str, int]:
    from core.infra.database import KnowledgeItemDB, get_session_factory
    from sqlalchemy import select

    factory = get_session_factory()
    async with factory() as session:
        # Column projection only: the sweep touches seven fields of every row,
        # never ORM mutations — loading full entities per knowledge_item is waste.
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
                )
            )
        ).all()

    queued = 0
    for row in rows:
        # 跳过未绑定知识库的知识条目——遵守向量写入不变量。
        if not row.knowledge_base_id:
            continue
        path = Path(row.storage_path)
        if not path.exists():
            continue
        mtime = datetime.fromtimestamp(path.stat().st_mtime, tz=UTC)
        indexed_at = row.updated_at or row.created_at
        # 陈旧 = 从未索引（重试失败尝试）或文件在索引后
        # 被外部替换/编辑（mtime 晚于记录）。
        stale = not row.indexed or mtime > indexed_at
        # 并发防重：已有索引任务在飞的知识条目不入队，避免重复 embedding。
        if not stale or await is_index_in_flight(row.id):
            continue
        from tasks.registry import index_knowledge_item

        index_knowledge_item.delay(row.id, row.user_id)
        queued += 1
    return {"queued": queued}


def run_reindex_sweep() -> dict[str, Any]:
    """Celery 任务包装器的同步入口点。"""
    import asyncio

    return asyncio.run(_reindex_sweep())
