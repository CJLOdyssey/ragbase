"""在线质量监控路由 —— R3 指标 + 告警（ENTERPRISE_RAG_TOP_BAR §4 #7）。

基于滑动窗口或显式的 since/until 范围，提供检索/反馈聚合数据、
错误预算综合健康分、阈值告警以及多窗口燃烧率告警。
所有指标接口均为纯只读；唯一可写的是用户级阈值配置
（``/api/monitoring/settings``，仅管理员可改）。

视角约定：
- ``scope=me``（默认）只读本人数据；
- ``scope=all`` 仅管理员可用，聚合全站数据；
- ``knowledge_base_id`` 按“检索发生时会话绑定的知识库”归因。
"""

from typing import Any

from auth import CurrentUser, get_user_id, require_role
from core.error_codes import ErrorCode, error_response
from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field
from pydantic.alias_generators import to_camel
from repository.health_history import list_health_snapshots
from repository.latency_distribution import latency_heatmap, latency_scatter
from repository.monitoring import (
    root_cause_breakdown,
    top_queries,
)
from repository.monitoring_settings import (
    DEFAULT_THRESHOLDS,
    get_thresholds,
    resolve_thresholds,
    save_thresholds,
)
from repository.monitoring_timeseries import quality_timeseries
from services.health_score import build_quality_summary

from routers.monitoring_scope import MonitoringScope, monitoring_scope
from routers.window_range import WindowBounds, bounded_window

router = APIRouter(
    tags=["monitoring"],
    dependencies=[Depends(require_role("admin", "auditor"))],
)


class ThresholdSettingsIn(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    max_empty_recall_pct: float = Field(ge=0, le=100)
    max_p95_latency_ms: int = Field(ge=1, le=60000)
    min_good_ratio: float = Field(ge=0, le=1)


@router.get("/api/monitoring/summary", response_model=dict[str, Any])
async def get_quality_summary(
    request: Request,
    ms: MonitoringScope = Depends(monitoring_scope),
    # window_hours=0 表示全部时间（timeseries 端点使用有界网格）。
    # since/until 覆盖滑动窗口（由依赖完成校验）。
    bounds: WindowBounds = Depends(bounded_window),
    max_empty_recall_pct: float | None = Query(None, ge=0, le=100),
    max_p95_latency_ms: int | None = Query(None, ge=1, le=60000),
    min_good_ratio: float | None = Query(None, ge=0, le=1),
) -> Any:
    """质量指标 + 综合健康分 + 阈值/燃烧率告警。

    阈值优先级：显式 query 参数 > 用户配置 > 系统默认。
    """
    user_id = get_user_id(request)
    thresholds = await resolve_thresholds(
        user_id,
        max_empty_recall_pct=max_empty_recall_pct,
        max_p95_latency_ms=max_p95_latency_ms,
        min_good_ratio=min_good_ratio,
    )
    return await build_quality_summary(
        user_id,
        bounds.window_hours,
        since=bounds.since,
        until=bounds.until,
        max_empty_recall_pct=thresholds["max_empty_recall_pct"],
        max_p95_latency_ms=thresholds["max_p95_latency_ms"],
        min_good_ratio=thresholds["min_good_ratio"],
        filt=ms.filter,
        scope=ms.scope,
        knowledge_base_id=ms.knowledge_base_id,
    )


@router.get("/api/monitoring/settings", response_model=dict[str, Any])
async def get_monitoring_settings(
    ms: MonitoringScope = Depends(monitoring_scope),
) -> Any:
    """读取当前用户的阈值配置（无配置行时返回系统默认值）。"""
    thresholds = await get_thresholds(ms.current_user.id)
    return {
        "thresholds": thresholds,
        "defaults": DEFAULT_THRESHOLDS,
        "can_edit": "admin" in ms.current_user.roles,
    }


@router.put("/api/monitoring/settings", response_model=dict[str, Any])
async def update_monitoring_settings(
    body: ThresholdSettingsIn,
    ms: MonitoringScope = Depends(monitoring_scope),
) -> Any:
    """保存管理员的质量阈值；阈值同时驱动健康分、告警与图表阈值线。"""
    if "admin" not in ms.current_user.roles:
        raise error_response(
            ErrorCode.AUTH_INSUFFICIENT_ROLE,
            detail="仅管理员可修改质量阈值",
        )
    thresholds = await save_thresholds(
        ms.current_user.id,
        max_empty_recall_pct=body.max_empty_recall_pct,
        max_p95_latency_ms=body.max_p95_latency_ms,
        min_good_ratio=body.min_good_ratio,
    )
    return {
        "thresholds": thresholds,
        "defaults": DEFAULT_THRESHOLDS,
        "can_edit": True,
    }


@router.get("/api/monitoring/health-score/history", response_model=dict[str, Any])
async def get_health_score_history(
    request: Request,
    current_user: CurrentUser = Depends(require_role("admin", "auditor")),
    hours: int = Query(168, ge=1, le=24 * 90),
) -> Any:
    """按时间升序排列的已持久化分数快照（每小时采样一次）。

    快照按“各时段生效的用户阈值”计算；全站视角不提供单条分数趋势，
    前端在 scope=all 时隐藏该曲线。
    """
    _ = current_user
    user_id = get_user_id(request)
    points = await list_health_snapshots(user_id, hours)
    return {"hours": hours, "points": points}


@router.get("/api/monitoring/timeseries", response_model=dict[str, Any])
async def get_quality_timeseries(
    request: Request,
    ms: MonitoringScope = Depends(monitoring_scope),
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
        filt=ms.filter,
    )


@router.get("/api/monitoring/root-causes", response_model=dict[str, Any])
async def get_root_causes(
    request: Request,
    ms: MonitoringScope = Depends(monitoring_scope),
    bounds: WindowBounds = Depends(bounded_window),
) -> Any:
    """差评反馈的分流构成 + 按根因分类的计数（帕累托图数据源）。"""
    user_id = get_user_id(request)
    return await root_cause_breakdown(
        user_id,
        bounds.window_hours,
        since=bounds.since,
        until=bounds.until,
        filt=ms.filter,
    )


@router.get("/api/monitoring/top-queries", response_model=dict[str, Any])
async def get_top_queries(
    request: Request,
    ms: MonitoringScope = Depends(monitoring_scope),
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
        filt=ms.filter,
    )


@router.get("/api/monitoring/latency-heatmap", response_model=dict[str, Any])
async def get_latency_heatmap(
    request: Request,
    ms: MonitoringScope = Depends(monitoring_scope),
    bounds: WindowBounds = Depends(bounded_window),
) -> Any:
    """每个时间桶 × 固定延迟区间的检索次数（热力图数据源）。"""
    user_id = get_user_id(request)
    return await latency_heatmap(
        user_id,
        bounds.window_hours,
        since=bounds.since,
        until=bounds.until,
        filt=ms.filter,
    )


@router.get("/api/monitoring/latency-scatter", response_model=dict[str, Any])
async def get_latency_scatter(
    request: Request,
    ms: MonitoringScope = Depends(monitoring_scope),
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
        filt=ms.filter,
    )
