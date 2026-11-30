"""统一快照辅助函数——管理版本快照的会话生命周期。

用法::

    from repository.snapshot_helper import build_table_snapshot

    snapshot = build_table_snapshot(item)
"""

from collections.abc import Callable
from typing import Any

from core.infra.logging_config import get_logger
from sqlalchemy.ext.asyncio import AsyncSession

logger = get_logger(__name__)


async def with_session(
    fn: Callable[..., Any],
    *,
    resource_type: str,
    resource_id: str,
    session: AsyncSession | None = None,
    **kwargs: Any,
) -> None:
    """在会话中执行 *fn*，或复用已有会话。

    若提供了 ``session``，则直接用它调用 *fn*。
    否则从工厂获取新会话，在其中运行 *fn*，然后提交会话。

    Args:
        fn: 接受 ``(session, resource_id)`` 的异步可调用对象。
        resource_type: 版本资源类型标签（如 ``"run"``）。
        resource_id: 业务实体主键。
        session: 可选的可复用异步会话。
        **kwargs: 转发给 *fn*。
    """
    if session is not None:
        await fn(session, resource_type, resource_id, **kwargs)
        return

    from core.infra.database import get_session_factory

    factory = get_session_factory()
    async with factory() as s:
        await fn(s, resource_type, resource_id, **kwargs)
        await s.commit()


def build_table_snapshot(item: Any, exclude: set[str] | None = None) -> dict[str, Any]:
    """通过遍历表列，从 SQLAlchemy 模型实例构建快照
    字典。

    Args:
        item: 带有 ``__table__`` 的 SQLAlchemy 模型实例。
        exclude: 要排除的列名（默认 ``{"id", "created_at", "updated_at"}``
                 ）。

    Returns:
        适合 ``create_version`` 的 JSON 安全 ``dict``。
    """
    if exclude is None:
        exclude = {"id", "created_at", "updated_at"}
    snapshot: dict[str, Any] = {}
    for c in item.__table__.columns:
        name = c.name
        if name in exclude:
            continue
        val = getattr(item, name, None)
        if val is not None and hasattr(val, "isoformat"):
            val = val.isoformat()
        snapshot[name] = val
    return snapshot
