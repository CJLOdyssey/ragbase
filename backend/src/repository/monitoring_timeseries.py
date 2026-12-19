"""按时间分桶的监控网格（趋势/热力图/散点图共享辅助函数）。

从 ``repository.monitoring`` 中拆出，以遵守 ≤400 行的模块规则。
分桶在 Python 中完成，而非使用 SQL 的 ``date_trunc``/``strftime``：
单元测试使用的内存 sqlite 缺少 PG 的日期函数，Python 路径可保证两种后端
行为一致——与父模块中最近秩百分位数的取舍相同。
"""

from datetime import UTC, datetime, timedelta
from typing import Any

from core.infra.database import (
    get_session_factory,
)
from orm import (
    FeedbackLog,
    RetrievalLogDB,
)
from sqlalchemy import ColumnElement, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from repository.monitoring_filter import MonitoringFilter
from repository.monitoring_shared import (
    percentile_nearest_rank,
    resolve_window_lower,
    window_conds,
)

# Trend-bucket granularity ladder (hours); pick the finest that keeps the
# grid ≤ ~48 points, so "all time" stays bounded too.
_BUCKET_LADDER_H = (1, 4, 12, 24, 72, 168, 336, 720)
MAX_BUCKETS = 48


def bucket_hours(span_hours: float) -> int:
    """使网格点数不超过 MAX_BUCKETS 的最细阶梯粒度。"""
    for bucket in _BUCKET_LADDER_H:
        if span_hours / bucket <= MAX_BUCKETS:
            return bucket
    return _BUCKET_LADDER_H[-1]


async def resolve_grid_anchor(
    session: AsyncSession,
    user_id: str | None,
    lower_eff: datetime | None,
    upper: datetime,
    session_ids: tuple[str, ...] | None = None,
) -> tuple[datetime, float]:
    """对齐分桶网格的有效跨度锚点（时序/热力图）。

    显式下界优先；否则回退到该视角下最早的检索记录（“全部时间”），
    日志为空时取最近 24 小时。
    返回 ``(anchor, span_hours>=1)``。
    """
    anchor = lower_eff
    if anchor is None:
        conds: list[ColumnElement[bool]] = []
        if user_id is not None:
            conds.append(RetrievalLogDB.user_id == user_id)
        if session_ids is not None:
            conds.append(RetrievalLogDB.session_id.in_(session_ids))
        oldest = (
            await session.execute(
                select(func.min(RetrievalLogDB.created_at)).where(*conds)
            )
        ).scalar_one_or_none()
        anchor = oldest if oldest is not None else upper - timedelta(hours=24)
    anchor = anchor if anchor.tzinfo else anchor.replace(tzinfo=UTC)
    return anchor, max((upper - anchor).total_seconds() / 3600, 1.0)


def align_index(ts: datetime, start: datetime, bucket: int, size: int) -> int | None:
    """``ts`` 的分桶网格索引；超出 ``[start, start+size)`` 时返回 None。"""
    ts = ts if ts.tzinfo else ts.replace(tzinfo=UTC)
    offset = (ts - start).total_seconds() / 3600
    idx = int(offset // bucket)
    return idx if 0 <= idx < size else None


async def quality_timeseries(
    user_id: str,
    window_hours: int,
    *,
    include_previous: bool = False,
    since: datetime | None = None,
    until: datetime | None = None,
    filt: MonitoringFilter | None = None,
) -> dict[str, Any]:
    """在同一对齐时间网格上的检索 + 反馈趋势。

    ``window_hours <= 0`` 表示“全部时间”：跨度由最早日志行推导，
    网格上限为最近的 MAX_BUCKETS 个桶。显式 ``since``/``until`` 覆盖滑动窗口。

    ``include_previous``（仅预设窗口）将获取范围加倍，并额外返回同一分桶网格上
    紧邻的等长前一周期——索引对齐，便于叠加幽灵线并计算真实的前期差值。
    """
    factory = get_session_factory()
    scope = filt or MonitoringFilter(user_id)
    retrieval_extra: tuple[ColumnElement[bool], ...] = ()
    if scope.session_ids is not None:
        retrieval_extra = (RetrievalLogDB.session_id.in_(scope.session_ids),)
    feedback_extra: tuple[ColumnElement[bool], ...] = ()
    if scope.run_ids is not None:
        feedback_extra = (FeedbackLog.run_id.in_(scope.run_ids),)

    # Granularity and point count depend only on the current window length
    # (not the previous period), keeping behavior identical to single-window.
    upper = until if until is not None else datetime.now(UTC)
    lower_eff = resolve_window_lower(window_hours, since)
    async with factory() as session:
        anchor, span_h = await resolve_grid_anchor(
            session, scope.user_id, lower_eff, upper, scope.session_ids
        )

        bucket = bucket_hours(span_h)
        n_points = min(max(-(-span_h // bucket), 1), MAX_BUCKETS)

        # 仅预设时间窗存在上一周期；自定义范围
        # 没有标准的“上一周期”对应项。
        periods = (
            2
            if include_previous and window_hours > 0 and since is None and until is None
            else 1
        )
        total_points = int(n_points) * periods
        start = upper - timedelta(hours=bucket * total_points)

        retrieval_conds = window_conds(
            RetrievalLogDB.user_id,
            RetrievalLogDB.created_at,
            scope.user_id,
            start,
            upper,
            retrieval_extra,
        )
        rows = (
            await session.execute(
                select(
                    RetrievalLogDB.created_at,
                    RetrievalLogDB.hit_count,
                    RetrievalLogDB.latency_ms,
                ).where(*retrieval_conds)
            )
        ).all()
        feedback_rows = (
            await session.execute(
                select(FeedbackLog.created_at, FeedbackLog.rating).where(
                    *window_conds(
                        FeedbackLog.user_id,
                        FeedbackLog.created_at,
                        scope.user_id,
                        start,
                        upper,
                        feedback_extra,
                    )
                )
            )
        ).all()

    # 将两组数据对齐到同一网格：第 i 点覆盖 (start + i*bucket, …]。
    grid: list[dict[str, Any]] = [
        {
            "ts": (start + timedelta(hours=i * bucket)).isoformat(),
            "retrievals": 0,
            "empty_count": 0,
            "latencies": [],
            "hits": [],
            "good": 0,
            "bad": 0,
        }
        for i in range(total_points)
    ]

    def _idx_of(ts: datetime) -> int | None:
        return align_index(ts, start, bucket, len(grid))

    for created_at, hit_count, latency_ms in rows:
        idx = _idx_of(created_at)
        if idx is None:
            continue
        point = grid[idx]
        point["retrievals"] += 1
        if (hit_count or 0) <= 0:
            point["empty_count"] += 1
        if hit_count is not None:
            point["hits"].append(hit_count)
        if latency_ms is not None:
            point["latencies"].append(latency_ms)

    for created_at, rating in feedback_rows:
        idx = _idx_of(created_at)
        if idx is None:
            continue
        grid[idx]["good" if rating == "good" else "bad"] += 1

    points = [
        {
            "ts": p["ts"],
            "retrievals": p["retrievals"],
            "empty_count": p["empty_count"],
            "avg_hits": round(sum(p["hits"]) / len(p["hits"]), 2) if p["hits"] else None,
            "avg_latency_ms": (
                round(sum(p["latencies"]) / len(p["latencies"])) if p["latencies"] else None
            ),
            # 每桶百分位驱动页面上的延迟带图表。
            "latency_p50_ms": percentile_nearest_rank(p["latencies"], 50),
            "latency_p95_ms": percentile_nearest_rank(p["latencies"], 95),
            "latency_p99_ms": percentile_nearest_rank(p["latencies"], 99),
            "good": p["good"],
            "bad": p["bad"],
        }
        for p in grid
    ]

    split = int(n_points)
    previous_points: list[dict[str, Any]] | None = None
    if periods == 2:
        previous_points = points[:split]
        points = points[split:]
    return {
        "window_hours": window_hours,
        "bucket_hours": bucket,
        "points": points,
        "previous_points": previous_points,
    }
