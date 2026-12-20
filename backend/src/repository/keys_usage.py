"""API key 用量统计——token 审计日志与按日聚合。

用法::

    from repository.keys_usage import log_key_usage, get_key_usage_daily

    await log_key_usage(key_id, user_id, run_id, provider, model, tokens_prompt=100)
    rows = await get_key_usage_daily(user_id, from_date, to_date)
"""

from datetime import UTC, date, datetime, time, timedelta
from typing import Any
from uuid import uuid4

from core.infra.database import get_session_factory
from orm import KeyUsageLog
from sqlalchemy import func, select


async def sum_user_tokens_since(user_id: str, since: datetime) -> int:
    """某用户自某时间点以来消耗的 LLM token 总量（用于预算检查）。

    查询只追加的 KeyUsageLog（每次调用记录 tokens_total）。
    """
    factory = get_session_factory()
    async with factory() as session:
        result = await session.execute(
            select(func.coalesce(func.sum(KeyUsageLog.tokens_total), 0)).where(
                KeyUsageLog.user_id == user_id,
                KeyUsageLog.created_at >= since,
            )
        )
        return int(result.scalar_one())


async def log_key_usage(
    key_id: str | None,
    user_id: str,
    run_id: str | None,
    provider: str,
    model: str,
    tokens_prompt: int = 0,
    tokens_completion: int = 0,
    duration_ms: int = 0,
    status: str = "success",
    error_message: str | None = None,
) -> None:
    """在审计日志记录一次 LLM 调用。"""
    total = tokens_prompt + tokens_completion
    factory = get_session_factory()
    async with factory() as session:
        log = KeyUsageLog(
            id=str(uuid4()),
            key_id=key_id,
            user_id=user_id,
            run_id=run_id,
            provider=provider,
            model=model,
            tokens_prompt=tokens_prompt,
            tokens_completion=tokens_completion,
            tokens_total=total,
            duration_ms=duration_ms,
            status=status,
            error_message=error_message,
        )
        session.add(log)
        await session.commit()


async def get_key_usage_daily(
    user_id: str,
    from_date: date,
    to_date: date,
    key_id: str | None = None,
    model: str | None = None,
) -> dict[str, Any]:
    """按自然日聚合调用日志，用于模型中心的用量面积图。

    只统计成功调用；日期边界按 UTC 计算，与 ``log_key_usage`` 的
    “今日/本月”口径保持一致。返回结果只包含有数据的日期，缺失日期由前端补 0。
    """
    factory = get_session_factory()
    start = datetime.combine(from_date, time.min, tzinfo=UTC)
    end = datetime.combine(to_date + timedelta(days=1), time.min, tzinfo=UTC)
    day = func.date(KeyUsageLog.created_at).label("day")

    async with factory() as session:
        stmt = (
            select(
                day,
                func.count(KeyUsageLog.id).label("requests"),
                func.coalesce(func.sum(KeyUsageLog.tokens_total), 0).label("tokens"),
            )
            .where(
                KeyUsageLog.user_id == user_id,
                KeyUsageLog.status == "success",
                KeyUsageLog.created_at >= start,
                KeyUsageLog.created_at < end,
            )
            .group_by(day)
            .order_by(day)
        )
        if key_id:
            stmt = stmt.where(KeyUsageLog.key_id == key_id)
        if model:
            stmt = stmt.where(KeyUsageLog.model == model)

        result = await session.execute(stmt)
        days = [
            {
                "date": str(row.day),
                "requests": int(row.requests or 0),
                "tokens": int(row.tokens or 0),
            }
            for row in result.all()
        ]

    return {
        "from": from_date.isoformat(),
        "to": to_date.isoformat(),
        "total_requests": sum(item["requests"] for item in days),
        "total_tokens": sum(item["tokens"] for item in days),
        "days": days,
    }
