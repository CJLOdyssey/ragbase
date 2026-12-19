"""RAG 质量反馈——用户回答是在线评估回路的输入。

“差评”评分会将 (run, question, answer, sources) 快照导出，供后续有人将其
整理为黄金用例（backend/tests/eval/golden_qa.json）。快照在评分时捕获，
因此即使消息/运行之后被编辑或删除，评估记录仍可审计
（NVIDIA：“将响应与其引用一并记录”）。

alembic p9g3n009/p9g3n011 定义了 feedback_logs (id, run_id, user_id, rating,
query, answer, sources, created_at)。
"""

import json
from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

from core.infra.database import get_session_factory
from orm import FeedbackLog, ProjectRun
from sqlalchemy import select

from repository.message_repo import get_messages

VALID_RATINGS = {"good", "bad"}


def _parse_sources(raw: str | None) -> list[dict[str, Any]]:
    """解析 JSON sources 列；数据缺失或损坏时降级为 []。

    sources 是辅助的引用元数据；损坏的值不得阻塞反馈录入，因此失败时
    静默视为“无来源”。
    """
    if not raw:
        return []
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, list) else []
    except json.JSONDecodeError:
        return []


async def _snapshot_for_run(run_id: str) -> tuple[str | None, str | None, list[dict[str, Any]]]:
    """为某次运行的反馈抓取（需求、最新助手回答、来源）。"""
    factory = get_session_factory()
    async with factory() as session:
        run = await session.get(ProjectRun, run_id)
        query = run.requirement if run else None
    messages = await get_messages(run_id)
    answer = None
    sources: list[dict[str, Any]] = []
    for m in reversed(messages):
        if m.role != "user" and m.content:
            answer = m.content
            sources = _parse_sources(m.sources)
            break
    return query, answer, sources


async def create_feedback(run_id: str, user_id: str, rating: str) -> dict[str, Any]:
    """记录某次运行的评分，并快照其查询、回答和来源。"""
    if rating not in VALID_RATINGS:
        raise ValueError(f"rating must be one of {sorted(VALID_RATINGS)}")
    query, answer, sources = await _snapshot_for_run(run_id)
    factory = get_session_factory()
    async with factory() as session:
        row = FeedbackLog(
            id=str(uuid4()),
            run_id=run_id,
            user_id=user_id,
            rating=rating,
            query=query,
            answer=answer,
            sources=json.dumps(sources, ensure_ascii=False) if sources else None,
        )
        session.add(row)
        await session.commit()
        return {
            "id": row.id,
            "run_id": run_id,
            "user_id": user_id,
            "rating": rating,
            "query": query,
            "answer": answer,
            "sources": sources,
        }


async def list_feedback(user_id: str, limit: int = 200) -> list[dict[str, Any]]:
    """返回用户的反馈条目，最新的在前。"""
    factory = get_session_factory()
    async with factory() as session:
        stmt = (
            select(FeedbackLog)
            .where(FeedbackLog.user_id == user_id)
            .order_by(FeedbackLog.created_at.desc())
            .limit(limit)
        )
        rows = (await session.execute(stmt)).scalars().all()
    return [
        {
            "id": r.id,
            "run_id": r.run_id,
            "rating": r.rating,
            "query": r.query,
            "answer": r.answer,
            "sources": _parse_sources(r.sources),
            "created_at": (r.created_at or datetime.now(UTC)).isoformat(),
        }
        for r in rows
    ]
