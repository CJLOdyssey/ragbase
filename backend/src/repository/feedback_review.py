"""差评复核队列——人工分诊存储（读/写）。

用法::

    from repository.feedback_review import list_bad_feedback, upsert_review

    items, total = await list_bad_feedback(user_id, status="pending", page=1, page_size=20)
    review = await upsert_review(user_id=u, feedback_id=f, status="resolved", root_cause="wrong_answer")
"""

import json
from datetime import UTC, datetime, timedelta
from typing import Any

from core.infra.database import (
    get_session_factory,
)
from orm import (
    FeedbackLog,
    FeedbackReviewDB,
    KnowledgeBaseDB,
    KnowledgeItemDB,
)
from sqlalchemy import func, or_, select

from repository.monitoring_filter import MonitoringFilter
from repository.monitoring_shared import ROOT_CAUSES

ALLOWED_CAUSES = set(ROOT_CAUSES)
ALLOWED_STATUSES = {"pending", "resolved", "dismissed"}


def _parse_sources(raw: str | None) -> list[dict[str, Any]]:
    """解析反馈快照里的引用来源；损坏或非数组视为无来源。"""
    if not raw:
        return []
    try:
        parsed = json.loads(raw)
    except (json.JSONDecodeError, TypeError):
        return []
    return [item for item in parsed if isinstance(item, dict)] if isinstance(parsed, list) else []


async def _load_source_metadata(
    sources_by_item: dict[str, list[dict[str, Any]]],
) -> tuple[
    dict[str, dict[str, Any]],
    dict[str, dict[str, Any]],
]:
    """批量回查引用条目的当前名称与知识库归属。

    ``feedback_logs.sources`` 是评价时刻的快照；知识条目可能已改名或删除。
    这里只补充“当前名称 + 当前知识库”，不改变历史快照本身。
    """
    item_ids = {
        str(src.get("knowledge_item_id"))
        for sources in sources_by_item.values()
        for src in sources
        if src.get("knowledge_item_id")
    }
    if not item_ids:
        return {}, {}

    factory = get_session_factory()
    async with factory() as session:
        item_rows = (
            await session.execute(
                select(
                    KnowledgeItemDB.id,
                    KnowledgeItemDB.name,
                    KnowledgeItemDB.knowledge_base_id,
                ).where(KnowledgeItemDB.id.in_(item_ids))
            )
        ).all()
        kb_ids = {
            str(row.knowledge_base_id)
            for row in item_rows
            if row.knowledge_base_id
        }
        kb_rows = (
            await session.execute(
                select(KnowledgeBaseDB.id, KnowledgeBaseDB.name).where(
                    KnowledgeBaseDB.id.in_(kb_ids)
                )
            )
        ).all() if kb_ids else []
    item_map = {
        str(row.id): {
            "knowledge_item_id": str(row.id),
            "knowledge_item_name": row.name,
            "knowledge_base_id": str(row.knowledge_base_id)
            if row.knowledge_base_id
            else None,
        }
        for row in item_rows
    }
    kb_map = {str(row.id): {"id": str(row.id), "name": row.name} for row in kb_rows}
    return item_map, kb_map


async def list_bad_feedback(
    user_id: str,
    window_hours: int = 0,
    status: str | None = None,
    page: int = 1,
    page_size: int = 20,
    *,
    since: datetime | None = None,
    until: datetime | None = None,
    cursor: str | None = None,
    root_cause: str | None = None,
    filt: MonitoringFilter | None = None,
) -> tuple[list[dict[str, Any]], int]:
    """列出差评反馈，可按复核状态与根因过滤。

    返回 {反馈字段..., review: {...}|None, sources, related_knowledge_bases}
    形式的行，最新的在前。``filt`` 支持全站视角与知识库维度；
    ``root_cause`` 只命中已标记该根因的差评。
    """
    scope = filt or MonitoringFilter(user_id)
    factory = get_session_factory()
    async with factory() as session:
        conds = [FeedbackLog.rating == "bad"]
        if scope.user_id is not None:
            conds.append(FeedbackLog.user_id == scope.user_id)
        if scope.run_ids is not None:
            conds.append(FeedbackLog.run_id.in_(scope.run_ids))
        lower = (
            since
            if since is not None
            else (
                datetime.now(UTC) - timedelta(hours=window_hours)
                if window_hours > 0
                else None
            )
        )
        if lower is not None:
            conds.append(FeedbackLog.created_at >= lower)
        if until is not None:
            conds.append(FeedbackLog.created_at <= until)
        base = (
            select(FeedbackLog, FeedbackReviewDB)
            .outerjoin(FeedbackReviewDB, FeedbackReviewDB.feedback_id == FeedbackLog.id)
            .where(*conds)
        )
        if status == "pending":
            # 未审查（无 review 行，LEFT JOIN 后 status 为 NULL）≡ 待处理，
            # 与 root_cause_breakdown 的派生口径一致；直接等值比较会漏掉全部
            # 未审查差评（NULL == 'pending' 恒为假），导致队列恒空。
            base = base.where(
                or_(
                    FeedbackReviewDB.status.is_(None),
                    FeedbackReviewDB.status == "pending",
                )
            )
        elif status is not None:
            base = base.where(FeedbackReviewDB.status == status)
        if root_cause is not None:
            base = base.where(FeedbackReviewDB.root_cause == root_cause)

        count_q = select(func.count()).select_from(
            base.order_by(None).subquery()
        )
        total = int((await session.execute(count_q)).scalar() or 0)

        if cursor:
            cursor_row = (
                await session.execute(
                    select(FeedbackLog.created_at, FeedbackLog.id).where(
                        FeedbackLog.id == cursor
                    )
                )
            ).one_or_none()
            if cursor_row is not None:
                created_at, cursor_id = cursor_row
                base = base.where(
                    (FeedbackLog.created_at < created_at)
                    | (
                        (FeedbackLog.created_at == created_at)
                        & (FeedbackLog.id < cursor_id)
                    )
                )
            rows = (
                await session.execute(
                    base.order_by(FeedbackLog.created_at.desc(), FeedbackLog.id.desc()).limit(
                        page_size
                    )
                )
            ).all()
        else:
            rows = (
                await session.execute(
                    base.order_by(FeedbackLog.created_at.desc())
                    .offset((page - 1) * page_size)
                    .limit(page_size)
                )
            ).all()

    sources_by_item: dict[str, list[dict[str, Any]]] = {
        fb.id: _parse_sources(fb.sources) for fb, _review in rows
    }
    item_meta, kb_meta = await _load_source_metadata(sources_by_item)

    items = []
    for fb, review in rows:
        parsed_sources: list[dict[str, Any]] = []
        related_kbs: dict[str, dict[str, Any]] = {}
        for src in sources_by_item.get(fb.id, []):
            item_id = src.get("knowledge_item_id")
            meta = item_meta.get(str(item_id)) if item_id else None
            source = dict(src)
            if meta:
                source["knowledge_item_name"] = (
                    meta.get("knowledge_item_name") or source.get("knowledge_item_name")
                )
                kb_id = meta.get("knowledge_base_id")
                kb = kb_meta.get(str(kb_id)) if kb_id else None
                if kb:
                    source["knowledge_base_id"] = kb["id"]
                    source["knowledge_base_name"] = kb["name"]
                    related_kbs[kb["id"]] = kb
            parsed_sources.append(source)
        items.append(
            {
                "feedback_id": fb.id,
                "run_id": fb.run_id,
                "query": fb.query,
                "answer": fb.answer,
                "created_at": fb.created_at.isoformat() if fb.created_at else None,
                "sources": parsed_sources,
                "related_knowledge_bases": list(related_kbs.values()),
                "review": (
                    {
                        "status": review.status,
                        "root_cause": review.root_cause,
                        "note": review.note,
                        "updated_at": (
                            review.updated_at.isoformat()
                            if review.updated_at
                            else None
                        ),
                    }
                    if review
                    else None
                ),
            }
        )
    return items, total


async def upsert_review(
    *,
    user_id: str,
    feedback_id: str,
    status: str,
    root_cause: str | None = None,
    note: str | None = None,
    enforce_owner: bool = True,
) -> dict[str, Any] | None:
    """为差评创建或更新分诊记录。

    返回复核数据；默认当反馈不属于该用户时返回 None。
    ``enforce_owner=False`` 仅供管理员的全站复核视角使用。
    """
    if status not in ALLOWED_STATUSES:
        raise ValueError(f"invalid status: {status}")
    if root_cause is not None and root_cause not in ALLOWED_CAUSES:
        raise ValueError(f"invalid root_cause: {root_cause}")

    clean_note = (note or "").strip() or None
    factory = get_session_factory()
    async with factory() as session:
        fb = await session.get(FeedbackLog, feedback_id)
        if fb is None or fb.rating != "bad":
            return None
        if enforce_owner and fb.user_id != user_id:
            return None

        review = (
            await session.execute(
                select(FeedbackReviewDB).where(
                    FeedbackReviewDB.feedback_id == feedback_id
                )
            )
        ).scalar_one_or_none()

        now = datetime.now(UTC)
        if review is None:
            review = FeedbackReviewDB(
                feedback_id=feedback_id,
                user_id=fb.user_id,
                status=status,
                root_cause=root_cause,
                note=clean_note,
                created_at=now,
                updated_at=now,
            )
            session.add(review)
        else:
            review.status = status
            review.root_cause = root_cause
            review.note = clean_note
            review.updated_at = now
        await session.commit()
        return {
            "feedback_id": feedback_id,
            "status": review.status,
            "root_cause": review.root_cause,
            "note": review.note,
            "updated_at": review.updated_at.isoformat(),
        }
