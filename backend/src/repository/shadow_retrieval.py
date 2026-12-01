"""影子检索日志（O4）——只追加的变体配置对比。

与 retrieval_logs 分离，因此同一查询的影子回放绝不会污染在线监控指标
（空召回率、延迟分位数）。构造上即不可变：只创建，无更新/删除。

用法::

    from repository.shadow_retrieval import create_shadow_log

    await create_shadow_log(user_id=u, query=q, variant="v2-lexical", latency_ms=80, hit_count=4)
"""

from typing import Any

from core.infra.database import get_session_factory
from orm import ShadowRetrievalLogDB

from repository.retrieval_logs import sources_to_json


async def create_shadow_log(
    *,
    user_id: str,
    query: str,
    variant: str,
    latency_ms: int,
    hit_count: int,
    session_id: str | None = None,
    top_k: int = 5,
    rerank: bool = False,
    min_score: float | None = None,
    sources: list[dict[str, Any]] | None = None,
) -> None:
    """追加一条影子检索日志用于变体对比。"""
    entry = ShadowRetrievalLogDB(
        user_id=user_id,
        session_id=session_id,
        query=query,
        top_k=top_k,
        rerank=rerank,
        min_score=min_score,
        latency_ms=latency_ms,
        hit_count=hit_count,
        sources=sources_to_json(sources),
        variant=variant,
    )
    factory = get_session_factory()
    async with factory() as session:
        session.add(entry)
        await session.commit()
