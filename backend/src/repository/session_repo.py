"""会话仓库——对话会话的 CRUD。"""

from datetime import UTC, datetime
from uuid import uuid4

from core.infra.database import SessionDB, get_session_factory
from core.infra.logging_config import get_logger
from sqlalchemy import desc, select, text

logger = get_logger(__name__)


async def create_session(
    title: str = "新对话", user_id: str = "default",
    kind: str = "normal",
    knowledge_base_ids: list[str] | None = None,
) -> SessionDB:
    """创建新的对话会话并返回持久化后的行。

    Args:
        title: 会话的显示标题。
        user_id: 所有者用户 ID。
        kind: 会话类型——normal、agent 或 team。

    Returns:
        新创建的 SessionDB 实例。

    """
    factory = get_session_factory()
    async with factory() as session:
        obj = SessionDB(
            id=str(uuid4()),
            title=title,
            user_id=user_id,
            kind=kind,
            knowledge_base_ids=knowledge_base_ids or [],
            created_at=datetime.now(UTC),
            updated_at=datetime.now(UTC),
        )
        session.add(obj)
        await session.commit()
        await session.refresh(obj)
        return obj


async def get_session(session_id: str) -> SessionDB | None:
    """按主键 ID 获取单个会话；缺失时返回 None。"""
    factory = get_session_factory()
    async with factory() as session:
        return await session.get(SessionDB, session_id)


async def get_sessions(
    limit: int = 50, user_id: str | None = None
) -> list[SessionDB]:
    """返回最近的会话，可按用户过滤。

    Args:
        limit: 返回会话的最大数量。
        user_id: 若设置，则仅返回该用户拥有的会话。

    Returns:
        按最后更新降序排列的 SessionDB 行列表。

    """
    factory = get_session_factory()
    async with factory() as session:
        stmt = select(SessionDB)
        if user_id:
            stmt = stmt.where(SessionDB.user_id == user_id)
        stmt = stmt.order_by(
            desc(SessionDB.is_pinned),
            desc(SessionDB.updated_at),
        ).limit(limit)
        result = await session.execute(stmt)
        return list(result.scalars().all())


async def _update_session(session_id: str, **fields: object) -> SessionDB | None:
    """将 *fields* 应用到会话行；返回刷新后的行，或 None。

    显式更新 ``updated_at``，使该行即使新值与旧值相同也会出现在最近会话列表
    顶部——仅靠 ``onupdate`` 在没有属性变化时会跳过 UPDATE。
    """
    factory = get_session_factory()
    async with factory() as session:
        obj = await session.get(SessionDB, session_id)
        if not obj:
            return None
        for name, value in fields.items():
            setattr(obj, name, value)
        obj.updated_at = datetime.now(UTC)
        await session.commit()
        await session.refresh(obj)
        return obj


async def update_session_pin(session_id: str, is_pinned: bool) -> SessionDB | None:
    """置顶/取消置顶会话。返回刷新后的行；未找到返回 None。"""
    return await _update_session(session_id, is_pinned=is_pinned)


async def update_session_title(session_id: str, title: str) -> SessionDB | None:
    """更新会话标题并返回刷新后的行。"""
    return await _update_session(session_id, title=title)


async def update_session_kbs(session_id: str, kb_ids: list[str]) -> SessionDB | None:
    """设置绑定到聊天会话的知识库 ID。"""
    return await _update_session(session_id, knowledge_base_ids=kb_ids)


async def delete_session(session_id: str) -> bool:
    """按 ID 删除会话。未找到返回 False。"""
    factory = get_session_factory()
    async with factory() as session:
        obj = await session.get(SessionDB, session_id)
        if not obj:
            return False
        await session.delete(obj)
        await session.commit()
        return True


async def delete_vector_chunks_by_session(session_id: str) -> None:
    """清理因会话删除而孤立的向量分块（尽力而为）。

    失败即放行：清理失败（例如某些环境中不存在 vector_chunks）绝不能
    破坏会话删除本身。
    """
    factory = get_session_factory()
    async with factory() as session:
        try:
            await session.execute(
                text("DELETE FROM vector_chunks WHERE session_id = :sid"),
                {"sid": session_id},
            )
            await session.commit()
        except Exception:
            logger.warning(
                "Failed to clean vector chunks for session %s; orphans may remain",
                session_id,
                exc_info=True,
            )
