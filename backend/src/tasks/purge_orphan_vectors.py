"""定期清理孤立向量分块 —— 即未绑定知识库的资源。

Celery beat 每小时运行一次：清除 knowledge_base_id 为 NULL 且
indexed 标记为 True 的资源的向量分块，然后重置 indexed 标记，
使其在被分配到知识库后能够正常重建索引。具备幂等性 ——
没有孤立数据时运行也无妨。
"""

from typing import Any


async def _purge_orphan_vectors() -> dict[str, int]:
    from core.infra.database import get_session_factory
    from sqlalchemy import text

    factory = get_session_factory()
    async with factory() as session:
        rows = (
            await session.execute(
                text(
                    "SELECT id FROM knowledge_items "
                    "WHERE indexed = TRUE AND knowledge_base_id IS NULL"
                )
            )
        ).all()

    if not rows:
        return {"purged": 0}

    orphan_ids = [row[0] for row in rows]

    from rag.rag_store import PgVectorStore

    await PgVectorStore().clear_knowledge_items(orphan_ids)

    async with factory() as session:
        await session.execute(
            text(
                "UPDATE knowledge_items SET indexed = FALSE, index_error = :err "
                "WHERE id = ANY(:ids)"
            ),
            {"err": "purged: no knowledge base", "ids": orphan_ids},
        )
        await session.commit()

    return {"purged": len(orphan_ids)}


def run_purge_orphan_vectors() -> dict[str, Any]:
    """Celery 任务包装器的同步入口点。"""
    import asyncio

    return asyncio.run(_purge_orphan_vectors())
