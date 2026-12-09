"""监控仓库的共享查询辅助函数（公共 API）。

这些工具被 ``repository.monitoring``、``repository.monitoring_timeseries``
和 ``repository.latency_distribution`` 使用；它们刻意设为公开（无前导下划线），
因为跨越了仓库包内的模块边界。计数在 SQL 中聚合；延迟分位数在 Python 中
基于有界样本计算，从而保证 PostgreSQL 与单元测试使用的内存 sqlite 行为一致。
"""

from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import ColumnElement
from sqlalchemy.orm import InstrumentedAttribute

# Cap latency samples pulled for percentile computation (defensive bound for
# very large windows — alerting percentiles stay stable beyond this).
LATENCY_SAMPLE_LIMIT = 10000

# Single source of truth for bad-feedback root causes: consumed by
# feedback_review (validation set) and monitoring (aggregation columns).
ROOT_CAUSES = ("retrieval_miss", "wrong_answer", "bad_format", "other")


def window_since(window_hours: int) -> datetime | None:
    """窗口下界；None 表示“全部时间”（window_hours <= 0）。"""
    if window_hours <= 0:
        return None
    return datetime.now(UTC) - timedelta(hours=window_hours)


def resolve_window_lower(
    window_hours: int, since: datetime | None
) -> datetime | None:
    """自定义 ``since`` 覆盖滑动窗口下界。"""
    return since if since is not None else window_since(window_hours)


def window_conds(
    user_col: InstrumentedAttribute[Any],
    time_col: InstrumentedAttribute[datetime],
    user_id: str | None,
    lower: datetime | None,
    upper: datetime | None = None,
    extra: tuple[ColumnElement[bool], ...] = (),
) -> list[ColumnElement[bool]]:
    """通用 WHERE 条件：用户隔离 + 可选时间边界 + 维度过滤。

    ``user_id=None`` 表示全站视角（仅管理员），此时不施加用户条件；
    其余调用方一律传入具体用户，维持“默认只读本人数据”的隔离语义。
    """
    conds: list[ColumnElement[bool]] = []
    if user_id is not None:
        conds.append(user_col == user_id)
    if lower is not None:
        conds.append(time_col >= lower)
    if upper is not None:
        conds.append(time_col <= upper)
    conds.extend(extra)
    return conds


def percentile_nearest_rank(values: list[int], pct: int) -> int | None:
    """最近秩百分位数；无样本时返回 None。"""
    if not values:
        return None
    ordered = sorted(values)
    idx = min(len(ordered) - 1, max(0, round(pct / 100 * len(ordered)) - 1))
    return ordered[idx]
