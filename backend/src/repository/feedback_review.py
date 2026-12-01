"""差评复核队列——人工分诊存储（读/写）。

用法::

    from repository.feedback_review import list_bad_feedback, upsert_review

    items, total = await list_bad_feedback(user_id, status="pending", page=1, page_size=20)
    review = await upsert_review(user_id=u, feedback_id=f, status="resolved", root_cause="wrong_answer")
"""

from datetime import UTC, datetime, timedelta
from typing import Any

from core.infra.database import FeedbackLog, FeedbackReviewDB, get_session_factory
from sqlalchemy import func, or_, select

from repository.monitoring_shared import ROOT_CAUSES

ALLOWED_CAUSES = set(ROOT_CAUSES)
ALLOWED_STATUSES = {"pending", "resolved", "dismissed"}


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
) -> tuple[list[dict[str, Any]], int]:
    """列出差评反馈，可按复核状态过滤。

    返回 {反馈字段..., review: {...}|None} 形式的行，最新的在前。
    ``cursor`` 为上一页最后一行的 feedback id；提供时按 created_at+id
    做 keyset 分页，避免新反馈插入导致重复/漏项。不提供时保留 page
    兼容既有调用方。
    """
    factory = get_session_factory()
    async with factory() as session:
        conds = [
            FeedbackLog.user_id == user_id,
            FeedbackLog.rating == "bad",
        ]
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

    items = []
    for fb, review in rows:
        items.append(
            {
                "feedback_id": fb.id,
                "run_id": fb.run_id,
                "query": fb.query,
                "answer": fb.answer,
                "created_at": fb.created_at.isoformat() if fb.created_at else None,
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
) -> dict[str, Any] | None:
    """为差评创建或更新分诊记录。

    返回复核数据；当反馈不属于该用户时返回 None
    （针对 feedback_logs 强制执行所有权校验）。
    """
    if status not in ALLOWED_STATUSES:
        raise ValueError(f"invalid status: {status}")
    if root_cause is not None and root_cause not in ALLOWED_CAUSES:
        raise ValueError(f"invalid root_cause: {root_cause}")

    factory = get_session_factory()
    async with factory() as session:
        fb = await session.get(FeedbackLog, feedback_id)
        if fb is None or fb.user_id != user_id or fb.rating != "bad":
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
                user_id=user_id,
                status=status,
                root_cause=root_cause,
                note=note,
                created_at=now,
                updated_at=now,
            )
            session.add(review)
        else:
            review.status = status
            review.root_cause = root_cause
            review.note = note
            review.updated_at = now
        await session.commit()
        return {
            "feedback_id": feedback_id,
            "status": review.status,
            "root_cause": review.root_cause,
            "note": review.note,
            "updated_at": review.updated_at.isoformat(),
        }
