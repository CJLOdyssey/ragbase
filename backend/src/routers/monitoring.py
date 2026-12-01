"""在线质量监控路由 —— R3 指标 + 告警（ENTERPRISE_RAG_TOP_BAR §4 #7）。

基于滑动窗口或显式的 since/until 范围，提供每用户的检索/反馈聚合数据、
错误预算综合健康分、阈值告警以及多窗口燃烧率告警。
所有接口均为纯只读，指标数据供前端面板使用。
业务编排位于 ``services.health_score``，
路由层仅将 HTTP 请求绑定到领域调用。
"""

from typing import Any

from auth import get_user_id, require_role
from fastapi import APIRouter, Depends, Query, Request
from repository.health_history import list_health_snapshots
from repository.latency_distribution import latency_heatmap, latency_scatter
from repository.monitoring import (
    root_cause_breakdown,
    top_queries,
)
from repository.monitoring_timeseries import quality_timeseries
from services.health_score import build_quality_summary

from routers.window_range import WindowBounds, bounded_window

router = APIRouter(
    tags=["monitoring"],
    dependencies=[Depends(require_role("admin", "auditor"))],
)


@router.get("/api/monitoring/summary", response_model=dict[str, Any])
async def get_quality_summary(
    request: Request,
    # window_hours=0 表示全部时间（timeseries 端点使用有界网格）。
    # since/until 覆盖滑动窗口（由依赖完成校验）。
    bounds: WindowBounds = Depends(bounded_window),
    max_empty_recall_pct: float = Query(15.0, ge=0, le=100),
    max_p95_latency_ms: int = Query(8000, ge=1),
    min_good_ratio: float = Query(0.6, ge=0, le=1),
) -> Any:
    """质量指标 + 综合健康分 + 阈值/燃烧率告警。"""
    return await build_quality_summary(
        get_user_id(request),
        bounds.window_hours,
        since=bounds.since,
        until=bounds.until,
        max_empty_recall_pct=max_empty_recall_pct,
        max_p95_latency_ms=max_p95_latency_ms,
        min_good_ratio=min_good_ratio,
    )


@router.get("/api/monitoring/health-score/history", response_model=dict[str, Any])
async def get_health_score_history(
    request: Request,
    hours: int = Query(168, ge=1, le=24 * 90),
) -> Any:
    """按时间升序排列的已持久化分数快照（每小时采样一次）。"""
    user_id = get_user_id(request)
    points = await list_health_snapshots(user_id, hours)
    return {"hours": hours, "points": points}


@router.get("/api/monitoring/timeseries", response_model=dict[str, Any])
async def get_quality_timeseries(
    request: Request,
    bounds: WindowBounds = Depends(bounded_window),
    # 上期序列（ghost 线 + 真·环比基线），仅预设窗口语义下有效。
    include_previous: bool = Query(False),
) -> Any:
    """在统一对齐的时间桶网格上的检索/反馈趋势（0 表示全部时间）。"""
    user_id = get_user_id(request)
    return await quality_timeseries(
        user_id,
        bounds.window_hours,
        include_previous=include_previous,
        since=bounds.since,
        until=bounds.until,
    )


@router.get("/api/monitoring/root-causes", response_model=dict[str, Any])
async def get_root_causes(
    request: Request,
    bounds: WindowBounds = Depends(bounded_window),
) -> Any:
    """差评反馈的分流构成 + 按根因分类的计数（帕累托图数据源）。"""
    user_id = get_user_id(request)
    return await root_cause_breakdown(
        user_id, bounds.window_hours, since=bounds.since, until=bounds.until
    )


@router.get("/api/monitoring/top-queries", response_model=dict[str, Any])
async def get_top_queries(
    request: Request,
    bounds: WindowBounds = Depends(bounded_window),
    kind: str = Query("empty", pattern="^(empty|slow)$"),
    limit: int = Query(10, ge=1, le=50),
) -> Any:
    """对反复出现的问题查询排序：按频率排列零命中查询，或按延迟排列慢查询。"""
    user_id = get_user_id(request)
    return await top_queries(
        user_id,
        bounds.window_hours,
        kind=kind,
        limit=limit,
        since=bounds.since,
        until=bounds.until,
    )


@router.get("/api/monitoring/latency-heatmap", response_model=dict[str, Any])
async def get_latency_heatmap(
    request: Request,
    bounds: WindowBounds = Depends(bounded_window),
) -> Any:
    """每个时间桶 × 固定延迟区间的检索次数（热力图数据源）。"""
    user_id = get_user_id(request)
    return await latency_heatmap(
        user_id, bounds.window_hours, since=bounds.since, until=bounds.until
    )


@router.get("/api/monitoring/latency-scatter", response_model=dict[str, Any])
async def get_latency_scatter(
    request: Request,
    bounds: WindowBounds = Depends(bounded_window),
    limit: int = Query(1000, ge=1, le=5000),
) -> Any:
    """有数量上限的、按时间从新到旧的检索采样：命中数与延迟的对比。"""
    user_id = get_user_id(request)
    return await latency_scatter(
        user_id,
        bounds.window_hours,
        limit=limit,
        since=bounds.since,
        until=bounds.until,
    )
