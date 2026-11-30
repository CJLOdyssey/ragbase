"""记忆条目仓库——会话级智能体记忆条目的 CRUD。"""

from datetime import UTC, datetime
from uuid import uuid4

from core.infra.database import MemoryEntry, get_session_factory
from sqlalchemy import select


async def get_session_memories(session_id: str) -> list[MemoryEntry]:
    """返回会话的所有记忆条目，按创建时间排序。"""
    factory = get_session_factory()
    async with factory() as session:
        stmt = (
            select(MemoryEntry)
            .where(MemoryEntry.session_id == session_id)
            .order_by(MemoryEntry.created_at)
        )
        result = await session.execute(stmt)
        return list(result.scalars().all())


async def get_memory_entry(memory_id: str) -> MemoryEntry | None:
    """按 ID 获取单个记忆条目；缺失时返回 None。"""
    factory = get_session_factory()
    async with factory() as session:
        return await session.get(MemoryEntry, memory_id)


async def create_memory_entry(
    session_id: str,
    run_id: str,
    agent_role: str,
    content_type: str,
    summary: str,
    details: str = "",
) -> MemoryEntry:
    """持久化新的智能体记忆条目。

    Args:
        session_id: 父会话的 UUID。
        run_id: 父运行的 UUID。
        agent_role: 产生该记忆的智能体角色。
        content_type: 类别标签（如 "decision"、"context"）。
        summary: 记忆的简短摘要。
        details: 可选的详细内容。

    Returns:
        新创建的 MemoryEntry 实例。

    """
    factory = get_session_factory()
    async with factory() as session:
        obj = MemoryEntry(
            id=str(uuid4()),
            session_id=session_id,
            run_id=run_id,
            agent_role=agent_role,
            content_type=content_type,
            summary=summary,
            details=details,
            created_at=datetime.now(UTC),
        )
        session.add(obj)
        await session.commit()
        await session.refresh(obj)
        return obj


async def clear_session_memories(session_id: str) -> None:
    """删除属于某会话的所有记忆条目。"""
    factory = get_session_factory()
    async with factory() as session:
        stmt = select(MemoryEntry).where(MemoryEntry.session_id == session_id)
        result = await session.execute(stmt)
        for obj in result.scalars().all():
            await session.delete(obj)
        await session.commit()


async def delete_memory_entry(memory_id: str) -> bool:
    """按 ID 删除单个记忆条目。未找到返回 False。"""
    factory = get_session_factory()
    async with factory() as session:
        obj = await session.get(MemoryEntry, memory_id)
        if not obj:
            return False
        await session.delete(obj)
        await session.commit()
        return True
