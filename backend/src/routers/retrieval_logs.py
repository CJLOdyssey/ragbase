"""检索日志浏览 API —— 分页展示检索活动日志。"""

import json
from datetime import datetime
from typing import Any

from auth import get_user_id, require_role
from core.infra.logging_config import get_logger
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel
from pydantic.alias_generators import to_camel
from repository.retrieval_logs import (
    get_retrieval_stats,
    list_retrieval_logs,
    paginate_retrieval_logs,
)

from routers.window_range import validate_since_until

logger = get_logger(__name__)
router = APIRouter(
    tags=["retrieval_logs"],
    dependencies=[Depends(require_role("admin", "auditor"))],
)


class RetrievalLogItem(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    id: str
    query: str
    session_id: str | None
    run_id: str | None
    latency_ms: int
    hit_count: int
    top_k: int
    rerank: bool
    min_score: float | None
    sources: list[dict[str, Any]] | None
    created_at: str


class RetrievalLogsResponse(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    items: list[RetrievalLogItem]
    total: int
    page: int
    page_size: int
    # 下一页游标；None 表示已到末页
    next_cursor: str | None = None


def _parse_sources(sources_json: str | None) -> list[dict[str, Any]] | None:
    """将 sources JSON 字符串解析为字典列表。"""
    if not sources_json:
        return None
    try:
        result = json.loads(sources_json)
        return result if isinstance(result, list) else None
    except (json.JSONDecodeError, TypeError):
        return None


@router.get("/api/retrieval-logs", response_model=RetrievalLogsResponse)
async def get_retrieval_logs(
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    cursor: str | None = Query(None, max_length=200),
    min_hit_count: int | None = Query(None, ge=0),
    max_latency_ms: int | None = Query(None, ge=0),
    empty_only: bool = Query(False),
    since_hours: int | None = Query(None, ge=0, le=24 * 30),
    since: datetime | None = Query(None),
    until: datetime | None = Query(None),
) -> Any:
    """分页并带筛选条件地列出当前用户的检索日志。

    首屏与翻页默认走游标（首屏返回 ``nextCursor``）；只有旧客户端
    显式指定 ``page>1`` 且不带游标时，才回退到 offset 查询。
    绝对的 ``since``/``until``（ISO 8601）优先于 ``since_hours``
    预设 —— 用于支持顶部 RangePicker 的自定义时间范围。
    """
    user_id = get_user_id(request)
    since, until = validate_since_until(since, until)

    next_cursor: str | None = None
    if cursor or page == 1:
        try:
            paged = await paginate_retrieval_logs(
                user_id=user_id,
                page_size=page_size,
                cursor=cursor,
                min_hit_count=min_hit_count,
                max_latency_ms=max_latency_ms,
                empty_only=empty_only,
                since_hours=since_hours,
                since=since,
                until=until,
            )
        except ValueError:
            raise HTTPException(status_code=400, detail="invalid cursor") from None
        items, total, next_cursor = paged.items, paged.total, paged.next_cursor
    else:
        items, total = await list_retrieval_logs(
            user_id=user_id,
            page=page,
            page_size=page_size,
            min_hit_count=min_hit_count,
            max_latency_ms=max_latency_ms,
            empty_only=empty_only,
            since_hours=since_hours,
            since=since,
            until=until,
        )

    log_items = [
        RetrievalLogItem(
            id=log.id,
            query=log.query,
            session_id=log.session_id,
            run_id=log.run_id,
            latency_ms=log.latency_ms,
            hit_count=log.hit_count,
            top_k=log.top_k,
            rerank=log.rerank,
            min_score=log.min_score,
            sources=_parse_sources(log.sources),
            created_at=log.created_at.isoformat(),
        )
        for log in items
    ]

    logger.info(
        "Retrieval logs fetched | user=%s | page=%d | total=%d",
        user_id, page, total,
    )

    return RetrievalLogsResponse(
        items=log_items,
        total=total,
        page=page,
        page_size=page_size,
        next_cursor=next_cursor,
    )


class LatencyBucket(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    range: str
    count: int
    percentage: float


class HitRateStats(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    total: int
    empty_recall: int
    hit_recall: int
    empty_recall_rate: float


class VolumeTrendPoint(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    ts: str
    count: int
    avg_latency: float


class DailyActivity(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    day: int
    hour: int
    count: int


class RetrievalStatsResponse(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    latency_distribution: list[LatencyBucket]
    hit_rate: HitRateStats
    volume_trend: list[VolumeTrendPoint]
    daily_activity: list[DailyActivity]


@router.get("/api/retrieval-logs/stats", response_model=RetrievalStatsResponse)
async def get_retrieval_logs_stats(
    request: Request,
    max_latency_ms: int | None = Query(None, ge=0),
    empty_only: bool = Query(False),
    since_hours: int | None = Query(None, ge=0, le=24 * 30),
    since: datetime | None = Query(None),
    until: datetime | None = Query(None),
) -> Any:
    """获取用于图表可视化的聚合检索统计。

    范围限定：``empty_only``/``max_latency_ms`` 仅作用于子集范围的
    聚合指标（数量趋势、每日活跃度）；构成类指标（延迟分布、
    命中率）始终报告完整时间窗的基线，以免针对自身维度的筛选
    使其退化为恒真命题。
    """
    user_id = get_user_id(request)
    since, until = validate_since_until(since, until)

    stats = await get_retrieval_stats(
        user_id=user_id,
        since_hours=since_hours,
        empty_only=empty_only,
        max_latency_ms=max_latency_ms,
        since=since,
        until=until,
    )

    logger.info("Retrieval stats fetched | user=%s", user_id)

    return RetrievalStatsResponse(
        latency_distribution=[
            LatencyBucket(**b) for b in stats.latency_distribution
        ],
        hit_rate=HitRateStats(**stats.hit_rate),
        volume_trend=[VolumeTrendPoint(**p) for p in stats.volume_trend],
        daily_activity=[DailyActivity(**d) for d in stats.daily_activity],
    )
