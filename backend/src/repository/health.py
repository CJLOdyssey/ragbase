"""用于 /api/health 端点的健康检查探针。

每个探针返回 ``"ok"`` 或失败消息——从不抛异常，因此单个依赖故障只报告
自身错误，不会拖垮整个健康检查端点。

用法::

    from repository.health import check_database, check_redis

    status = await check_database()  # "ok" | error message
"""

from __future__ import annotations

from broker import get_redis
from core.infra.database import get_session_factory
from sqlalchemy import text


async def check_database() -> str:
    """SELECT 1 成功则返回 'ok'，否则返回错误消息。"""
    try:
        factory = get_session_factory()
        async with factory() as session:
            await session.execute(text("SELECT 1"))
        return "ok"
    except Exception as e:
        return str(e)


async def check_redis() -> str:
    """Redis ping 成功则返回 'ok'，否则返回错误消息。"""
    try:
        r = get_redis()
        await r.ping()
        return "ok"
    except Exception as e:
        return str(e)
