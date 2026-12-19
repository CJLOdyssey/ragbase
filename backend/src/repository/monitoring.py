"""在线质量指标聚合 + 告警评估（R3，ENTERPRISE_RAG_TOP_BAR §4 #7）。

对只追加的 retrieval_logs 与 feedback_logs 进行只读分析。
计数在 SQL 中聚合；延迟分位数在 Python 中基于窗口内最新的有界样本计算
（见 ``monitoring_shared``）。时间分桶网格位于同级模块 ``monitoring_timeseries``。
"""

from datetime import UTC, datetime
from typing import Any

from core.infra.database import (
    get_session_factory,
)
from core.infra.logging_config import get_logger
from orm import (
    FeedbackLog,
    FeedbackReviewDB,
    ProjectRun,
    RetrievalLogDB,
    SessionDB,
)
from sqlalchemy import ColumnElement, distinct, func, select
from sqlalchemy.sql.functions import FunctionElement

from repository.monitoring_filter import MonitoringFilter
from repository.monitoring_shared import (
    LATENCY_SAMPLE_LIMIT,
    ROOT_CAUSES,
    percentile_nearest_rank,
    resolve_window_lower,
    window_conds,
)

logger = get_logger(__name__)


async def retrieval_summary(
    user_id: str,
    window_hours: int,
    *,
    since: datetime | None = None,
    until: datetime | None = None,
    latency_slo_ms: int = 8000,
    filt: MonitoringFilter | None = None,
) -> dict[str, Any]:
    """聚合窗口内的检索活动：量、空召回、延迟。

    ``window_hours <= 0`` 表示“全部时间”；显式指定 ``since``/``until``
    会覆盖滑动窗口边界。``latency_slo_ms`` 定义慢请求边界，用于计算
    错误预算健康分（超过该边界的请求占比在数学上等价于 p95 SLO）。
    """
    lower = resolve_window_lower(window_hours, since)
    scope = filt or MonitoringFilter(user_id)
    kb_extra: tuple[ColumnElement[bool], ...] = ()
    if scope.session_ids is not None:
        kb_extra = (RetrievalLogDB.session_id.in_(scope.session_ids),)
    factory = get_session_factory()
    async with factory() as session:
        agg = (
            select(
                func.count().label("total"),
                func.count().filter(RetrievalLogDB.hit_count <= 0).label("empty"),
                func.count()
                .filter(RetrievalLogDB.latency_ms > latency_slo_ms)
                .label("slow"),
                func.avg(RetrievalLogDB.hit_count).label("avg_hits"),
            ).where(
                *window_conds(
                    RetrievalLogDB.user_id,
                    RetrievalLogDB.created_at,
                    scope.user_id,
                    lower,
                    until,
                    kb_extra,
                )
            )
        )
        row = (await session.execute(agg)).one()
        total = int(row.total)
        empty_recall = int(row.empty)
        slow_count = int(row.slow)
        avg_hits = round(float(row.avg_hits), 2) if row.avg_hits is not None else None
        latency_stmt = (
            select(RetrievalLogDB.latency_ms)
            .where(
                *window_conds(
                    RetrievalLogDB.user_id,
                    RetrievalLogDB.created_at,
                    scope.user_id,
                    lower,
                    until,
                    kb_extra,
                )
            )
            # 按时间倒序采样：记录数超过上限时，取
            # 最新的流量（而非窗口末尾）用于告警。
            .order_by(RetrievalLogDB.created_at.desc())
            .limit(LATENCY_SAMPLE_LIMIT)
        )
        latencies = list((await session.execute(latency_stmt)).scalars())
    return {
        "total": total,
        "empty_recall_count": empty_recall,
        "empty_recall_rate": (empty_recall / total) if total else 0.0,
        "slow_count": slow_count,
        # 错误预算视图：超过 SLO 边界的请求占比，
        # 相当于事件级别的 p95 阈值。
        "slow_rate": (slow_count / total) if total else 0.0,
        "avg_hit_count": avg_hits,
        "latency_p50_ms": percentile_nearest_rank(latencies, 50),
        "latency_p95_ms": percentile_nearest_rank(latencies, 95),
        "latency_p99_ms": percentile_nearest_rank(latencies, 99),
    }


async def feedback_summary(
    user_id: str,
    window_hours: int,
    *,
    since: datetime | None = None,
    until: datetime | None = None,
    filt: MonitoringFilter | None = None,
) -> dict[str, Any]:
    """聚合窗口内的回答质量反馈：数量、好评率与“回答 run”漏斗。

    反馈行数（``total``）与回答 run 数原本是两个口径：用户可以对同一
    run 重复评价，也可能在窗口外回答后才补评价。若直接用
    ``feedback.total`` 当作“已评价”，漏斗第三级就会超过回答数。
    因此漏斗统一按 ``run_id`` 去重，并只统计“窗口内 completed 的 run”：

    - ``answered_runs``：窗口内完成的回答 run；
    - ``rated_answered_runs``：其中至少有一条评价的 run；
    - ``good_rated_runs``：其中至少有一条好评的 run。

    ``window_hours <= 0`` 表示“全部时间”。
    """
    lower = resolve_window_lower(window_hours, since)
    scope = filt or MonitoringFilter(user_id)
    feedback_extra: tuple[ColumnElement[bool], ...] = ()
    if scope.run_ids is not None:
        feedback_extra = (FeedbackLog.run_id.in_(scope.run_ids),)
    factory = get_session_factory()
    async with factory() as session:
        stmt = (
            select(
                func.count().label("total"),
                func.count().filter(FeedbackLog.rating == "good").label("good"),
            ).where(
                *window_conds(
                    FeedbackLog.user_id,
                    FeedbackLog.created_at,
                    scope.user_id,
                    lower,
                    until,
                    feedback_extra,
                )
            )
        )
        row = (await session.execute(stmt)).one()
        total = int(row.total)
        good = int(row.good)

        # 覆盖率分母：窗口内成功回答的 run——
        # 只有回答数量足够时，良好率才可信。
        answered = 0
        rated_answered = 0
        good_rated = 0
        try:
            base = (
                select(func.count(distinct(ProjectRun.id)))
                .select_from(ProjectRun)
                .join(SessionDB, ProjectRun.session_id == SessionDB.id)
                .where(ProjectRun.status == "completed")
            )
            if scope.user_id is not None:
                base = base.where(SessionDB.user_id == scope.user_id)
            if lower is not None:
                base = base.where(ProjectRun.created_at >= lower)
            if until is not None:
                base = base.where(ProjectRun.created_at <= until)
            if scope.run_ids is not None:
                base = base.where(ProjectRun.id.in_(scope.run_ids))

            answered = int((await session.execute(base)).scalar() or 0)

            rated_stmt = (
                base.join(FeedbackLog, FeedbackLog.run_id == ProjectRun.id)
            )
            rated_answered = int(
                (await session.execute(rated_stmt)).scalar() or 0
            )
            good_stmt = rated_stmt.where(FeedbackLog.rating == "good")
            good_rated = int((await session.execute(good_stmt)).scalar() or 0)
        except Exception:
            # 分母缺失时降级汇总，绝不阻断。
            logger.warning(
                "answered-runs count failed for user %s", user_id, exc_info=True
            )
            answered = 0
            rated_answered = 0
            good_rated = 0

    return {
        "total": total,
        "good_count": good,
        "bad_count": total - good,
        "good_ratio": (good / total) if total else None,
        "answered_runs": answered,
        "rated_answered_runs": rated_answered,
        "good_rated_runs": good_rated,
        "coverage_rate": (rated_answered / answered) if answered else None,
    }


def evaluate_alerts(
    retrieval: dict[str, Any],
    feedback: dict[str, Any],
    *,
    max_empty_recall_pct: float = 15.0,
    max_p95_latency_ms: int = 8000,
    min_good_ratio: float = 0.6,
) -> list[dict[str, Any]]:
    """将指标与阈值比较；纯函数，可完全单元测试。

    ``dimension`` 标明告警属于哪个健康分因子，供前端解释
    “总分被哪一维拖低”，避免用户误以为综合分本身应触发告警。
    """
    alerts: list[dict[str, Any]] = []

    empty_pct = retrieval.get("empty_recall_rate", 0.0) * 100
    if retrieval.get("total", 0) > 0 and empty_pct > max_empty_recall_pct:
        alerts.append(
            _alert(
                "warning",
                "empty_recall_high",
                empty_pct,
                max_empty_recall_pct,
                dimension="retrieval",
            )
        )

    p95 = retrieval.get("latency_p95_ms")
    if p95 is not None and p95 > max_p95_latency_ms:
        alerts.append(
            _alert(
                "warning",
                "p95_latency_high",
                p95,
                max_p95_latency_ms,
                dimension="latency",
            )
        )

    good_ratio = feedback.get("good_ratio")
    if feedback.get("total", 0) > 0 and good_ratio is not None and good_ratio < min_good_ratio:
        alerts.append(
            _alert(
                "warning",
                "good_ratio_low",
                good_ratio,
                min_good_ratio,
                dimension="satisfaction",
            )
        )

    return alerts


def _alert(
    level: str,
    code: str,
    current: float,
    threshold: float,
    *,
    dimension: str | None = None,
) -> dict[str, Any]:
    alert: dict[str, Any] = {
        "level": level,
        "code": code,
        "current": current,
        "threshold": threshold,
    }
    if dimension is not None:
        alert["dimension"] = dimension
    return alert


async def root_cause_breakdown(
    user_id: str,
    window_hours: int,
    *,
    since: datetime | None = None,
    until: datetime | None = None,
    filt: MonitoringFilter | None = None,
) -> dict[str, Any]:
    """聚合窗口内的差评分诊状态。

    对差评与其复核记录的连接结果做单次条件聚合：状态分布
    （未复核 ≡ pending）+ 按根因计数。``window_hours <= 0`` 表示“全部时间”。
    """
    lower = resolve_window_lower(window_hours, since)
    scope = filt or MonitoringFilter(user_id)
    feedback_extra: tuple[ColumnElement[bool], ...] = ()
    if scope.run_ids is not None:
        feedback_extra = (FeedbackLog.run_id.in_(scope.run_ids),)
    factory = get_session_factory()
    async with factory() as session:
        conds = window_conds(
            FeedbackLog.user_id,
            FeedbackLog.created_at,
            scope.user_id,
            lower,
            until,
            feedback_extra,
        )
        conds.append(FeedbackLog.rating == "bad")

        cols: list[ColumnElement[Any]] = [func.count().label("total")]
        for cause in ROOT_CAUSES:
            cols.append(
                func.count()
                .filter(FeedbackReviewDB.root_cause == cause)
                .label(f"c_{cause}")
            )
        cols.append(
            func.count()
            .filter(FeedbackReviewDB.status == "resolved")
            .label("resolved")
        )
        cols.append(
            func.count()
            .filter(FeedbackReviewDB.status == "dismissed")
            .label("dismissed")
        )
        stmt = (
            select(*cols)
            .select_from(FeedbackLog)
            .outerjoin(FeedbackReviewDB, FeedbackReviewDB.feedback_id == FeedbackLog.id)
            .where(*conds)
        )
        row = (await session.execute(stmt)).one()

    total = int(row.total)
    resolved = int(row.resolved)
    dismissed = int(row.dismissed)
    return {
        "window_hours": window_hours,
        "total_bad": total,
        # 未审核的负面反馈计为待处理（NULL 审核行不匹配
        # 任何状态过滤条件）。
        "pending": total - resolved - dismissed,
        "resolved": resolved,
        "dismissed": dismissed,
        "causes": [
            {"cause": cause, "count": int(getattr(row, f"c_{cause}"))}
            for cause in ROOT_CAUSES
        ],
    }


async def top_queries(
    user_id: str,
    window_hours: int,
    *,
    kind: str = "empty",
    limit: int = 10,
    since: datetime | None = None,
    until: datetime | None = None,
    filt: MonitoringFilter | None = None,
) -> dict[str, Any]:
    """对窗口内反复出现的问题查询排序。

    ``kind="empty"`` 按频率对零命中查询排序（需补充的语料缺口）；
    ``kind="slow"`` 按平均延迟排序（性能热点）。
    ``window_hours <= 0`` 表示“全部时间”。
    """
    lower = resolve_window_lower(window_hours, since)
    scope = filt or MonitoringFilter(user_id)
    kb_extra: tuple[ColumnElement[bool], ...] = ()
    if scope.session_ids is not None:
        kb_extra = (RetrievalLogDB.session_id.in_(scope.session_ids),)
    factory = get_session_factory()
    async with factory() as session:
        conds = window_conds(
            RetrievalLogDB.user_id,
            RetrievalLogDB.created_at,
            scope.user_id,
            lower,
            until,
            kb_extra,
        )
        order_col: FunctionElement[Any]
        if kind == "empty":
            conds.append(RetrievalLogDB.hit_count <= 0)
            order_col = func.count()
        else:
            order_col = func.avg(RetrievalLogDB.latency_ms)

        stmt = (
            select(
                RetrievalLogDB.query.label("query"),
                func.count().label("n"),
                func.avg(RetrievalLogDB.latency_ms).label("avg_latency"),
            )
            .where(*conds)
            .group_by(RetrievalLogDB.query)
            .order_by(order_col.desc())
            .limit(limit)
        )
        rows = (await session.execute(stmt)).all()

    return {
        "window_hours": window_hours,
        "kind": kind,
        "items": [
            {
                "query": r.query,
                "count": int(r.n),
                "avg_latency_ms": (
                    round(float(r.avg_latency)) if r.avg_latency is not None else None
                ),
            }
            for r in rows
        ],
    }


async def latest_activity_at(
    user_id: str,
    *,
    filt: MonitoringFilter | None = None,
) -> str | None:
    """返回该视角下最近一条检索或反馈的时间（ISO 字符串）。

    空窗口提示需要“最近数据在哪一天”，否则用户只会看到一片空白。
    """
    scope = filt or MonitoringFilter(user_id)
    kb_extra: tuple[ColumnElement[bool], ...] = ()
    if scope.session_ids is not None:
        kb_extra = (RetrievalLogDB.session_id.in_(scope.session_ids),)
    feedback_extra: tuple[ColumnElement[bool], ...] = ()
    if scope.run_ids is not None:
        feedback_extra = (FeedbackLog.run_id.in_(scope.run_ids),)
    factory = get_session_factory()
    async with factory() as session:
        latest_retrieval = (
            await session.execute(
                select(func.max(RetrievalLogDB.created_at)).where(
                    *window_conds(
                        RetrievalLogDB.user_id,
                        RetrievalLogDB.created_at,
                        scope.user_id,
                        None,
                        None,
                        kb_extra,
                    )
                )
            )
        ).scalar_one_or_none()
        latest_feedback = (
            await session.execute(
                select(func.max(FeedbackLog.created_at)).where(
                    *window_conds(
                        FeedbackLog.user_id,
                        FeedbackLog.created_at,
                        scope.user_id,
                        None,
                        None,
                        feedback_extra,
                    )
                )
            )
        ).scalar_one_or_none()
    candidates = [ts for ts in (latest_retrieval, latest_feedback) if ts is not None]
    if not candidates:
        return None
    latest = max(
        ts if ts.tzinfo else ts.replace(tzinfo=UTC) for ts in candidates
    )
    return latest.isoformat()
