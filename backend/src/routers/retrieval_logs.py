"""检索日志浏览 API —— 列表、统计聚合与 CSV 导出。"""

import csv
import io
from datetime import datetime
from typing import Any

from auth import CurrentUser, get_user_id, require_role
from core.infra.logging_config import get_logger
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel
from pydantic.alias_generators import to_camel
from repository.retrieval_logs import (
    RetrievalLogEnrichment,
    enrich_retrieval_logs,
    export_retrieval_logs,
    get_retrieval_stats,
    list_retrieval_logs,
    paginate_retrieval_logs,
    parse_sources,
)

from routers.window_range import validate_since_until

logger = get_logger(__name__)
router = APIRouter(
    tags=["retrieval_logs"],
    dependencies=[Depends(require_role("admin", "auditor"))],
)

# 导出上限：够用于复盘/论文附表，又不会拖垮浏览器与数据库。
EXPORT_MAX_ROWS = 2000
# scope=all 允许的角色（与该路由的整体权限一致）。
_ALL_SCOPE_ROLES = {"admin", "auditor"}


class RetrievalLogItem(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    id: str
    query: str
    session_id: str | None
    run_id: str | None
    user_id: str
    user_name: str | None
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


def _resolve_all_scope(scope: str, current_user: CurrentUser) -> bool:
    """scope=all 仅对审计角色生效；返回是否跨用户查询。

    路由级依赖已经保证调用方具备 admin/auditor 角色，这里再兜一层，
    防止未来调整路由权限时“全站”跟着泄漏。
    """
    if scope != "all":
        return False
    if not _ALL_SCOPE_ROLES.intersection(current_user.roles):
        raise HTTPException(status_code=403, detail="无权查看全站检索日志")
    return True


def _decorate_sources(
    sources: list[dict[str, Any]] | None,
    enrichment: RetrievalLogEnrichment,
) -> list[dict[str, Any]] | None:
    """在来源快照上补当前知识库归属；素材已删除时保持缺失。"""
    if not sources:
        return sources
    decorated: list[dict[str, Any]] = []
    for source in sources:
        merged = dict(source)
        meta = enrichment.knowledge_bases.get(
            str(source.get("knowledge_item_id") or "")
        )
        if meta:
            merged["knowledge_base_id"] = meta.get("knowledge_base_id")
            merged["knowledge_base_name"] = meta.get("knowledge_base_name")
        decorated.append(merged)
    return decorated


def _knowledge_base_label(sources: list[dict[str, Any]] | None) -> str:
    """一行日志涉及的知识库名（去重、按来源顺序），用于 CSV。"""
    if not sources:
        return ""
    names: list[str] = []
    for source in sources:
        name = source.get("knowledge_base_name")
        if isinstance(name, str) and name and name not in names:
            names.append(name)
    return " / ".join(names)


def _csv_safe(value: Any) -> str:
    """阻断 CSV 公式注入：以 = + - @ 开头的文本加单引号前缀。"""
    if value is None:
        return ""
    text = str(value)
    if text[:1] in {"=", "+", "-", "@", "\t", "\r"}:
        return f"'{text}"
    return text


@router.get("/api/retrieval-logs", response_model=RetrievalLogsResponse)
async def get_retrieval_logs(
    request: Request,
    current_user: CurrentUser = Depends(require_role("admin", "auditor")),  # noqa: B008 — FastAPI Depends 惯用法，必填依赖
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    cursor: str | None = Query(None, max_length=200),
    min_hit_count: int | None = Query(None, ge=0),
    max_latency_ms: int | None = Query(None, ge=0),
    empty_only: bool = Query(False),
    q: str | None = Query(None, max_length=200),
    scope: str = Query("mine", pattern="^(mine|all)$"),
    since_hours: int | None = Query(None, ge=0, le=24 * 30),
    since: datetime | None = Query(None),
    until: datetime | None = Query(None),
) -> Any:
    """分页并带筛选条件地列出检索日志。

    首屏与翻页默认走游标（首屏返回 ``nextCursor``）；只有旧客户端
    显式指定 ``page>1`` 且不带游标时，才回退到 offset 查询。
    绝对的 ``since``/``until``（ISO 8601）优先于 ``since_hours``
    预设 —— 用于支持顶部 RangePicker 的自定义时间范围。
    ``q`` 对查询内容做大小写不敏感的模糊匹配；``scope=all`` 需审计角色。
    """
    user_id = get_user_id(request)
    all_users = _resolve_all_scope(scope, current_user)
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
                q=q,
                all_users=all_users,
            )
        except ValueError:
            raise HTTPException(status_code=400, detail="游标无效") from None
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
            q=q,
            all_users=all_users,
        )

    enrichment = await enrich_retrieval_logs(items, include_users=all_users)
    log_items = [
        RetrievalLogItem(
            id=log.id,
            query=log.query,
            session_id=log.session_id,
            run_id=log.run_id,
            user_id=log.user_id,
            user_name=enrichment.user_names.get(log.user_id),
            latency_ms=log.latency_ms,
            hit_count=log.hit_count,
            top_k=log.top_k,
            rerank=log.rerank,
            min_score=log.min_score,
            sources=_decorate_sources(parse_sources(log.sources), enrichment),
            created_at=log.created_at.isoformat(),
        )
        for log in items
    ]

    logger.info(
        "Retrieval logs fetched | user=%s | scope=%s | page=%d | total=%d",
        user_id, scope, page, total,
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


class LatencyPercentiles(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    p50: int
    p90: int
    max: int


class RetrievalStatsResponse(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    latency_distribution: list[LatencyBucket]
    hit_rate: HitRateStats
    volume_trend: list[VolumeTrendPoint]
    daily_activity: list[DailyActivity]
    latency_percentiles: LatencyPercentiles


@router.get("/api/retrieval-logs/stats", response_model=RetrievalStatsResponse)
async def get_retrieval_logs_stats(
    request: Request,
    current_user: CurrentUser = Depends(require_role("admin", "auditor")),  # noqa: B008 — FastAPI Depends 惯用法，必填依赖
    max_latency_ms: int | None = Query(None, ge=0),
    empty_only: bool = Query(False),
    q: str | None = Query(None, max_length=200),
    scope: str = Query("mine", pattern="^(mine|all)$"),
    since_hours: int | None = Query(None, ge=0, le=24 * 30),
    since: datetime | None = Query(None),
    until: datetime | None = Query(None),
) -> Any:
    """获取用于图表可视化的聚合检索统计。

    范围限定：``empty_only``/``max_latency_ms``/``q`` 仅作用于子集范围的
    聚合指标（数量趋势、每日活跃度）；构成类指标（延迟分布、命中率、
    窗口分位）始终报告完整时间窗的基线，以免针对自身维度的筛选
    使其退化为恒真命题。
    """
    user_id = get_user_id(request)
    all_users = _resolve_all_scope(scope, current_user)
    since, until = validate_since_until(since, until)

    stats = await get_retrieval_stats(
        user_id=user_id,
        since_hours=since_hours,
        empty_only=empty_only,
        max_latency_ms=max_latency_ms,
        since=since,
        until=until,
        q=q,
        all_users=all_users,
    )

    logger.info("Retrieval stats fetched | user=%s | scope=%s", user_id, scope)

    return RetrievalStatsResponse(
        latency_distribution=[
            LatencyBucket(**b) for b in stats.latency_distribution
        ],
        hit_rate=HitRateStats(**stats.hit_rate),
        volume_trend=[VolumeTrendPoint(**p) for p in stats.volume_trend],
        daily_activity=[DailyActivity(**d) for d in stats.daily_activity],
        latency_percentiles=LatencyPercentiles(**stats.latency_percentiles),
    )


@router.get("/api/retrieval-logs/export")
async def export_retrieval_logs_csv(
    request: Request,
    current_user: CurrentUser = Depends(require_role("admin", "auditor")),  # noqa: B008 — FastAPI Depends 惯用法，必填依赖
    min_hit_count: int | None = Query(None, ge=0),
    max_latency_ms: int | None = Query(None, ge=0),
    empty_only: bool = Query(False),
    q: str | None = Query(None, max_length=200),
    scope: str = Query("mine", pattern="^(mine|all)$"),
    since_hours: int | None = Query(None, ge=0, le=24 * 30),
    since: datetime | None = Query(None),
    until: datetime | None = Query(None),
) -> Response:
    """按当前筛选导出最新至多 2000 条检索日志（UTF-8 BOM，Excel 可直接打开）。"""
    user_id = get_user_id(request)
    all_users = _resolve_all_scope(scope, current_user)
    since, until = validate_since_until(since, until)

    rows, total = await export_retrieval_logs(
        user_id,
        max_rows=EXPORT_MAX_ROWS,
        min_hit_count=min_hit_count,
        max_latency_ms=max_latency_ms,
        empty_only=empty_only,
        since_hours=since_hours,
        since=since,
        until=until,
        q=q,
        all_users=all_users,
    )
    enrichment = await enrich_retrieval_logs(rows, include_users=all_users)

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    headers = [
        "时间",
        "查询内容",
        "知识库",
        "命中数",
        "延迟(ms)",
        "TopK",
        "相似度阈值",
        "来源数",
    ]
    if all_users:
        headers.append("用户")
    writer.writerow(headers)

    for log in rows:
        sources = _decorate_sources(parse_sources(log.sources), enrichment)
        line: list[Any] = [
            log.created_at.isoformat(),
            _csv_safe(log.query),
            _csv_safe(_knowledge_base_label(sources)),
            log.hit_count,
            log.latency_ms,
            log.top_k,
            _csv_safe(log.min_score),
            len(sources or []),
        ]
        if all_users:
            line.append(
                _csv_safe(
                    enrichment.user_names.get(log.user_id) or log.user_id
                )
            )
        writer.writerow(line)

    if total > len(rows):
        writer.writerow([f"注：仅导出最新 {len(rows)} 条，当前筛选共 {total} 条"])

    payload = "\ufeff" + buffer.getvalue()
    filename = f"retrieval-logs-{datetime.now().strftime('%Y%m%d-%H%M')}.csv"
    logger.info(
        "Retrieval logs exported | user=%s | scope=%s | rows=%d | total=%d",
        user_id, scope, len(rows), total,
    )
    return Response(
        content=payload,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
