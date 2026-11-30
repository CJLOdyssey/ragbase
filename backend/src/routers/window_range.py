"""监控与日志读取端点共用的时间范围解析/校验。

旧调用方传入 ``window_hours``（以当前时刻为终点的滑动窗口）；
自定义范围的调用方传入 ``since``/``until`` ISO 日期时间，
覆盖滑动窗口的下界。校验逻辑集中在一处，使所有端点行为一致：
拒绝未来的 ``until``、拒绝倒置的时间范围、将跨度限制在 90 天以内，
以像 ``window_hours`` 一样保持聚合结果有界。
"""

from datetime import UTC, datetime, timedelta
from typing import NamedTuple

from fastapi import HTTPException, Query

_MAX_CUSTOM_SPAN = timedelta(days=90)
_FUTURE_TOLERANCE = timedelta(minutes=5)


class WindowBounds(NamedTuple):
    """解析后的时间边界，向下传给 repository 的聚合查询。"""

    window_hours: int
    """Echoed legacy parameter; lower bound is ignored when ``since`` set."""
    since: datetime | None
    """Lower bound; None = unbounded past."""
    until: datetime | None
    """Upper bound; None = now."""


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


def validate_since_until(
    since: datetime | None,
    until: datetime | None,
) -> tuple[datetime | None, datetime | None]:
    """校验绝对的 ``since``/``until`` 时间对，并返回带时区的值。

    监控与检索日志范围选择器的共用约定：
      - ``until`` 位于未来（超过 5 分钟容差）→ 拒绝
      - ``since >= 有效上界``（倒置/空范围）→ 拒绝
      - 跨度超过 90 天 → 拒绝（保持聚合结果有界）

    违反约定时抛出 ``HTTPException(422)``；返回带时区信息的
    ``(since, until)``（无时区的输入被假定为 UTC）。
    """
    if since is None and until is None:
        return None, None

    now = datetime.now(UTC)
    upper = _aware(until) if until is not None else None
    if upper is not None and upper > now + _FUTURE_TOLERANCE:
        raise HTTPException(status_code=422, detail="until 不能晚于当前时间")

    lower = _aware(since) if since is not None else None
    if lower is not None:
        effective_upper = upper or now
        if lower >= effective_upper:
            raise HTTPException(status_code=422, detail="since 必须早于 until")
        if effective_upper - lower > _MAX_CUSTOM_SPAN:
            raise HTTPException(
                status_code=422, detail="自定义时间范围不能超过 90 天"
            )

    return lower, upper


def bounded_window(
    window_hours: int = Query(24, ge=0, le=24 * 30),
    since: datetime | None = Query(None),
    until: datetime | None = Query(None),
) -> WindowBounds:
    """解析并校验通用时间范围的 FastAPI 依赖。"""
    lower, upper = validate_since_until(since, until)
    return WindowBounds(
        window_hours=window_hours, since=lower, until=upper
    )
