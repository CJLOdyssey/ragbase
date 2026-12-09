"""基于错误预算模型的综合健康分 + 燃烧率告警。

与 Google SRE Workbook 第 4-5 章保持一致：每个质量维度都建模为
由错误预算守护的“好事件”SLI。单项分数以已消耗预算倍数
``x = bad_rate / budget`` 为锚点：

    in-budget  (x ≤ 1):  score = 100 − 30x      （零消耗时为 100，
                                                 恰好到阈值时为 70）
    overspent  (1 < x ≤ 2): score = 70(2 − x)   （在 2 倍预算处衰减为 0）

阈值锚点使仪表盘与告警保持一致 —— ``score < 70``
⇔ 预算耗尽 ⇔ 静态阈值告警触发 —— 而衰减区间则为轻微越界
保留了区分度。

各维度（坏事件率 vs 预算）：
- retrieval    空召回查询           budget = max_empty_recall_pct / 100
- latency      延迟 > SLO 的查询    budget = SLOW_REQUEST_BUDGET（5%；
               "slow_rate <= 5%" 在数学上等价于 p95 <= SLO）
- satisfaction 差评                 budget = 1 - min_good_ratio

低样本量的反馈在评分前先做稳定化处理：n < MIN_FEEDBACK_SAMPLES
时直接丢弃该因子（权重在下游重新分配）；低于 WILSON_MIN_SAMPLES
时用 Wilson 下界替代原始好评率，使少量评分
无法伪装成稳定信号。

燃烧率告警遵循多窗口多燃烧率（MWMB）机制：只有当长窗口和
其尾部短窗口的预算消耗速度同时超过对应层级阈值时，维度才会
告警 —— 寻呼层级 FAST_BURN_RATE（14.4 倍），工单层级
SLOW_BURN_RATE（6 倍）。仅含纯函数，可完全单元测试。

新增维度 = 追加一条 ``_Dimension`` 条目；所有使用方
（分数、告警、权重）都从该单一表派生。
"""

from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from math import sqrt
from typing import Any, NamedTuple, TypedDict

from repository.monitoring_filter import MonitoringFilter

HealthFactorKey = str  # "retrieval" | "latency" | "satisfaction"


class HealthFactor(TypedDict):
    key: HealthFactorKey
    score: int | None  # null = 该因子窗口内无样本
    weight: float  # 重分配后的最终权重


class HealthScoreResult(TypedDict):
    score: int | None
    factors: list[HealthFactor]


# Latency error budget: fraction of requests allowed above the latency SLO.
# Equivalent formulation of the p95 threshold (p95 <= X  <=>  slow_rate <= 5%).
SLOW_REQUEST_BUDGET = 0.05

# Feedback stabilization (Wilson score interval at ~95% confidence).
WILSON_Z = 1.96
MIN_FEEDBACK_SAMPLES = 10
WILSON_MIN_SAMPLES = 30

# MWMB tiers from Google SRE Workbook Table 5-8 (30-day reference period).
FAST_BURN_RATE = 14.4
SLOW_BURN_RATE = 6.0

# Short-window derivation: trailing 1/12 of the long window, clamped to
# [5 minutes, 1 hour] per the workbook's k=12 heuristic.
SHORT_WINDOW_RATIO = 12.0
MIN_SHORT_WINDOW_H = 1.0 / 12.0
MAX_SHORT_WINDOW_H = 1.0


def wilson_lower_bound(good: int, total: int) -> float:
    """比例值的 Wilson 得分区间的下界。"""
    if total <= 0:
        return 0.0
    z2 = WILSON_Z * WILSON_Z
    n = float(total)
    p = good / n
    center = (p + z2 / (2 * n)) / (1 + z2 / n)
    half = WILSON_Z * sqrt(p * (1 - p) / n + z2 / (4 * n * n)) / (1 + z2 / n)
    return min(1.0, max(0.0, center - half))


def dimension_score(bad_rate: float, budget: float) -> int | None:
    """带阈值后衰减区间的错误预算分数。

    ``x = bad_rate / budget`` 是已消耗预算的倍数：
    - x ∈ [0, 1]  预算内：      100 → 70   （score = 30 + 70 × remaining）
    - x ∈ (1, 2]  超预算：      70 → 0     （随超支深度衰减）
    - x > 2:                      0

    将仪表盘与告警绑定在一起的不变式：``score < 70`` ⇔ 预算耗尽
    ⇔ 对应的静态阈值告警触发。衰减区间使轻微越界（p95 略高于 SLO）
    与灾难性越界在视觉上有所区别，
    而不是一律骤降为 0。
    """
    if budget <= 0:
        return None
    x = bad_rate / budget
    raw = (100 - 30 * x) if x <= 1 else 70 * (2 - x)
    return round(min(100.0, max(0.0, raw)))


def short_window_bounds(
    window_hours: int,
    since: datetime | None,
    until: datetime | None,
) -> tuple[datetime, datetime] | None:
    """用于 MWMB 检查的尾部子窗口 ``(since_short, upper)``。

    自定义 ``since``/``until`` 以 ``until``（或当前时刻）为锚点；
    预设窗口从当前时刻向前滑动。没有显式边界的全时段查询不存在
    有界长窗口，因此跳过燃烧率检查（返回 None）。
    """
    if since is not None and until is not None:
        span_h = (until - since).total_seconds() / 3600
        upper = until
    elif window_hours > 0:
        span_h = float(window_hours)
        upper = datetime.now(UTC)
    else:
        return None
    short_h = min(MAX_SHORT_WINDOW_H, max(span_h / SHORT_WINDOW_RATIO, MIN_SHORT_WINDOW_H))
    return upper - timedelta(hours=short_h), upper


def _effective_good_ratio(total: int, good_ratio: float | None) -> float | None:
    """经样本量稳定化处理的原始比率（不确定区间内使用 Wilson 下界）。"""
    if total <= 0 or good_ratio is None:
        return None
    if total >= WILSON_MIN_SAMPLES:
        return good_ratio
    if total < MIN_FEEDBACK_SAMPLES:
        return None
    return wilson_lower_bound(round(good_ratio * total), total)


def _empty_recall_bad_rate(
    retrieval: dict[str, Any], _feedback: dict[str, Any]
) -> float | None:
    if int(retrieval.get("total") or 0) <= 0:
        return None
    value = retrieval.get("empty_recall_rate")
    return float(value) if value is not None else None


def _slow_request_bad_rate(
    retrieval: dict[str, Any], _feedback: dict[str, Any]
) -> float | None:
    if int(retrieval.get("total") or 0) <= 0:
        return None
    value = retrieval.get("slow_rate")
    return float(value) if value is not None else None


def _satisfaction_bad_rate(
    _retrieval: dict[str, Any], feedback: dict[str, Any]
) -> float | None:
    eff_ratio = _effective_good_ratio(
        int(feedback.get("total") or 0), feedback.get("good_ratio")
    )
    return 1.0 - eff_ratio if eff_ratio is not None else None


class _Dimension(NamedTuple):
    """每个维度的单一事实来源（遵循 OCP：新增一条条目即可扩展）。"""

    key: HealthFactorKey
    weight: float
    budget_of: Callable[[float, float], float]
    """(max_empty_recall_pct, min_good_ratio) → error-budget share."""
    bad_rate_of: Callable[[dict[str, Any], dict[str, Any]], float | None]
    """(retrieval_summary, feedback_summary) → bad-event rate; None = no data."""


_DIMENSIONS: tuple[_Dimension, ...] = (
    _Dimension(
        "retrieval",
        0.3,
        lambda pct, _ratio: pct / 100.0,
        _empty_recall_bad_rate,
    ),
    _Dimension(
        "latency",
        0.3,
        lambda _pct, _ratio: SLOW_REQUEST_BUDGET,
        _slow_request_bad_rate,
    ),
    _Dimension(
        "satisfaction",
        0.4,
        lambda _pct, ratio: 1.0 - ratio,
        _satisfaction_bad_rate,
    ),
)


def compute_health_score(
    retrieval: dict[str, Any],
    feedback: dict[str, Any],
    *,
    max_empty_recall_pct: float = 15.0,
    min_good_ratio: float = 0.6,
) -> HealthScoreResult:
    """综合分数 = 各维度预算余量的加权平均值。

    没有样本（或无法定义预算）的因子取 ``score=None``，并按比例
    将其权重释放给有效因子；当所有因子都没有数据时，综合分数为
    ``None``。
    """
    scores: dict[HealthFactorKey, int | None] = {}
    for dim in _DIMENSIONS:
        budget = dim.budget_of(max_empty_recall_pct, min_good_ratio)
        bad_rate = dim.bad_rate_of(retrieval, feedback)
        scores[dim.key] = (
            dimension_score(bad_rate, budget) if bad_rate is not None else None
        )

    active_weight = sum(dim.weight for dim in _DIMENSIONS if scores[dim.key] is not None)
    factors: list[HealthFactor] = [
        {
            "key": dim.key,
            "score": scores[dim.key],
            "weight": (
                dim.weight / active_weight
                if active_weight > 0 and scores[dim.key] is not None
                else 0.0
            ),
        }
        for dim in _DIMENSIONS
    ]
    weighted = sum((f["score"] or 0) * f["weight"] for f in factors)
    score: int | None = (
        round(min(100.0, max(0.0, weighted))) if active_weight > 0 else None
    )
    return {"score": score, "factors": factors}


def evaluate_burn_rate_alerts(
    long_retrieval: dict[str, Any],
    long_feedback: dict[str, Any],
    short_retrieval: dict[str, Any],
    short_feedback: dict[str, Any],
    *,
    max_empty_recall_pct: float = 15.0,
    min_good_ratio: float = 0.6,
) -> list[dict[str, Any]]:
    """MWMB 告警检查：快慢预算燃烧需两个窗口同时确认。

    只有当某维度在长窗口和其尾部短窗口上的燃烧率同时超过对应层级
    阈值时才会告警 —— 以此过滤瞬时尖峰（Workbook 第 5 章 §6）。
    预算为零的维度会被跳过。
    """
    alerts: list[dict[str, Any]] = []
    for dim in _DIMENSIONS:
        budget = dim.budget_of(max_empty_recall_pct, min_good_ratio)
        if budget <= 0:
            continue
        bad_long = dim.bad_rate_of(long_retrieval, long_feedback)
        bad_short = dim.bad_rate_of(short_retrieval, short_feedback)
        if bad_long is None or bad_short is None:
            continue
        r_long = bad_long / budget
        r_short = bad_short / budget
        if r_long >= FAST_BURN_RATE and r_short >= FAST_BURN_RATE:
            alerts.append(_burn_alert("critical", dim.key, "fast", r_long, FAST_BURN_RATE))
        elif r_long >= SLOW_BURN_RATE and r_short >= SLOW_BURN_RATE:
            alerts.append(_burn_alert("warning", dim.key, "slow", r_long, SLOW_BURN_RATE))
    return alerts


def _burn_alert(
    level: str, key: str, tier: str, burn_rate: float, threshold: float
) -> dict[str, Any]:
    return {
        "level": level,
        "code": f"{key}_burn_{tier}",
        "current": round(burn_rate, 1),
        "threshold": threshold,
    }


# ---------------------------------------------------------------------------
# 汇总组装（服务层编排；路由层保持轻量）
# ---------------------------------------------------------------------------


async def build_quality_summary(
    user_id: str,
    window_hours: int,
    *,
    since: datetime | None = None,
    until: datetime | None = None,
    max_empty_recall_pct: float = 15.0,
    max_p95_latency_ms: int = 8000,
    min_good_ratio: float = 0.6,
    filt: MonitoringFilter | None = None,
    scope: str = "me",
    knowledge_base_id: str | None = None,
) -> dict[str, Any]:
    """完整的质量汇总数据：指标 + 健康分 + 合并后的告警 + 漏斗。

    获取长窗口聚合数据，并在存在有界锚点时
    额外获取用于 MWMB 燃烧率检查的尾部短窗口。
    阈值告警与燃烧率告警被拼接在一起 ——
    阈值越界是稳定的既有约定，燃烧率则补充了严重程度语义。

    ``funnel`` 明确拆成“检索漏斗”（次数）与“反馈漏斗”（run 去重），
    两者单位不同、不可拼成一条漏斗；``rated_feedback_total`` 保留原始
    评价条数，便于解释“评价行数 > 回答 run 数”的口径差异。
    """
    from repository.monitoring import (
        evaluate_alerts,
        feedback_summary,
        latest_activity_at,
        retrieval_summary,
    )

    retrieval = await retrieval_summary(
        user_id,
        window_hours,
        since=since,
        until=until,
        latency_slo_ms=max_p95_latency_ms,
        filt=filt,
    )
    feedback = await feedback_summary(
        user_id, window_hours, since=since, until=until, filt=filt
    )

    threshold_alerts = evaluate_alerts(
        retrieval,
        feedback,
        max_empty_recall_pct=max_empty_recall_pct,
        max_p95_latency_ms=max_p95_latency_ms,
        min_good_ratio=min_good_ratio,
    )
    health_score = compute_health_score(
        retrieval,
        feedback,
        max_empty_recall_pct=max_empty_recall_pct,
        min_good_ratio=min_good_ratio,
    )

    # MWMB 燃烧率检查需要长窗口末尾的子窗口；
    # 无明确边界的全部时间查询跳过该检查（没有有界锚点）。
    burn_alerts: list[dict[str, Any]] = []
    short_bounds = short_window_bounds(window_hours, since, until)
    if short_bounds is not None:
        short_since, short_until = short_bounds
        short_retrieval = await retrieval_summary(
            user_id,
            window_hours,
            since=short_since,
            until=short_until,
            latency_slo_ms=max_p95_latency_ms,
            filt=filt,
        )
        short_feedback = await feedback_summary(
            user_id,
            window_hours,
            since=short_since,
            until=short_until,
            filt=filt,
        )
        burn_alerts = evaluate_burn_rate_alerts(
            retrieval,
            feedback,
            short_retrieval,
            short_feedback,
            max_empty_recall_pct=max_empty_recall_pct,
            min_good_ratio=min_good_ratio,
        )

    retrieval_total = int(retrieval.get("total", 0))
    empty_total = int(retrieval.get("empty_recall_count", 0))
    answered_runs = int(feedback.get("answered_runs", 0))

    return {
        "window_hours": window_hours,
        "scope": scope,
        "knowledge_base_id": knowledge_base_id,
        "retrieval": retrieval,
        "feedback": feedback,
        "funnel": {
            "retrieval": {
                "total": retrieval_total,
                "hit": max(retrieval_total - empty_total, 0),
                "empty": empty_total,
                "unit": "retrievals",
            },
            "feedback": {
                "answered_runs": answered_runs,
                "rated_runs": int(feedback.get("rated_answered_runs", 0)),
                "good_runs": int(feedback.get("good_rated_runs", 0)),
                "rated_feedback_total": int(feedback.get("total", 0)),
                "unit": "runs",
            },
        },
        "health_score": health_score,
        "alerts": [*threshold_alerts, *burn_alerts],
        "thresholds": {
            "max_empty_recall_pct": max_empty_recall_pct,
            "max_p95_latency_ms": max_p95_latency_ms,
            "min_good_ratio": min_good_ratio,
        },
        "latest_data_at": await latest_activity_at(user_id, filt=filt),
    }
