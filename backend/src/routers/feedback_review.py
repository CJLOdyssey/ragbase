"""差评复核队列路由——对低质量回答进行人工分诊。"""

from typing import Any

from auth import get_user_id
from core.error_codes import ErrorCode, error_response
from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field
from pydantic.alias_generators import to_camel
from repository.feedback_review import list_bad_feedback, upsert_review

from routers.monitoring_scope import MonitoringScope, monitoring_scope
from routers.window_range import WindowBounds, bounded_window

router = APIRouter(tags=["monitoring"])


class BadFeedbackItem(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    feedback_id: str
    run_id: str
    query: str | None
    answer: str | None
    created_at: str | None
    sources: list[dict[str, Any]] = Field(default_factory=list)
    related_knowledge_bases: list[dict[str, Any]] = Field(default_factory=list)
    review: dict[str, Any] | None


class BadFeedbackResponse(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    items: list[BadFeedbackItem]
    total: int
    page: int
    page_size: int


class ReviewUpsertIn(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    status: str = Field(pattern="^(pending|resolved|dismissed)$")
    root_cause: str | None = Field(
        default=None,
        pattern="^(retrieval_miss|wrong_answer|bad_format|other)$",
    )
    note: str | None = Field(default=None, max_length=500)


@router.get("/api/monitoring/bad-feedback", response_model=BadFeedbackResponse)
async def get_bad_feedback(
    request: Request,
    ms: MonitoringScope = Depends(monitoring_scope),
    bounds: WindowBounds = Depends(bounded_window),
    status: str | None = Query(
        None, pattern="^(pending|resolved|dismissed)$"
    ),
    root_cause: str | None = Query(
        None, pattern="^(retrieval_miss|wrong_answer|bad_format|other)$"
    ),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    cursor: str | None = Query(None, description="上一页最后一行的 feedback id；提供时走 keyset 分页"),
) -> Any:
    """列出差评反馈（可按分诊状态与根因过滤）。

    传 ``cursor`` 时走稳定游标分页；不传时保留 page 兼容既有调用方。
    """
    user_id = get_user_id(request)
    items, total = await list_bad_feedback(
        user_id=user_id,
        window_hours=bounds.window_hours,
        status=status,
        page=page,
        page_size=page_size,
        since=bounds.since,
        until=bounds.until,
        cursor=cursor,
        root_cause=root_cause,
        filt=ms.filter,
    )
    return BadFeedbackResponse(
        items=[BadFeedbackItem(**item) for item in items],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.post("/api/monitoring/bad-feedback/{feedback_id}/review")
async def review_bad_feedback(
    feedback_id: str,
    body: ReviewUpsertIn,
    request: Request,
    ms: MonitoringScope = Depends(monitoring_scope),
) -> Any:
    """为一条差评创建/更新分诊记录（管理员全站视角可复核他人反馈）。"""
    user_id = get_user_id(request)
    result = await upsert_review(
        user_id=user_id,
        feedback_id=feedback_id,
        status=body.status,
        root_cause=body.root_cause,
        note=body.note,
        enforce_owner=not ms.all_users,
    )
    if result is None:
        raise error_response(ErrorCode.REVIEW_NOT_FOUND, detail="记录不存在")
    return result
