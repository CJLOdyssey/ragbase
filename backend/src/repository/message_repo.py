"""聊天消息仓库——对话消息的持久化。"""

import json
from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

from core.infra.database import ChatMessage, ProjectRun, get_session_factory
from sqlalchemy import select


async def save_message(
    run_id: str,
    role: str,
    sender_name: str,
    content: str,
    round_number: int,
    thinking: str | None = None,
    sources: list[dict[str, Any]] | None = None,
) -> None:
    """将聊天消息持久化到数据库。

    Args:
        run_id: 父运行的 UUID。
        role: 消息角色（"user" / "assistant"）。
        sender_name: 发送方的显示名称。
        content: 消息正文。
        round_number: 运行内从 1 开始的消息序号。
        thinking: 可选推理文本，与正文分开显示。
        sources: 可选的 RAG 引用来源，以 JSON 存储。

    """
    msg = ChatMessage(
        id=str(uuid4()),
        run_id=run_id,
        role=role,
        sender_name=sender_name,
        content=content,
        thinking=thinking,
        sources=json.dumps(sources, ensure_ascii=False) if sources else None,
        round_number=round_number,
        created_at=datetime.now(UTC),
    )
    factory = get_session_factory()
    async with factory() as session:
        session.add(msg)
        await session.commit()


async def update_message_content(message_id: str, content: str) -> None:
    """就地替换聊天消息的内容。消息不存在时不执行任何操作。"""
    factory = get_session_factory()
    async with factory() as session:
        msg = await session.get(ChatMessage, message_id)
        if msg is not None:
            msg.content = content
            await session.commit()


async def get_messages(run_id: str) -> list[ChatMessage]:
    """返回某次运行的所有聊天消息，按时间顺序排列。"""
    factory = get_session_factory()
    async with factory() as session:
        stmt = (
            select(ChatMessage).where(ChatMessage.run_id == run_id).order_by(ChatMessage.created_at)
        )
        result = await session.execute(stmt)
        return list(result.scalars().all())


get_run_messages = get_messages
# Backward-compatible alias of get_messages (kept for import stability).


async def get_session_messages(
    session_id: str, exclude_run_id: str | None = None
) -> list[ChatMessage]:
    """返回会话中所有运行里的全部聊天消息，按时间顺序排列。

    Args:
        session_id: 父会话的 UUID。
        exclude_run_id: 若提供，则跳过该运行的消息。

    Returns:
        按创建时间排序的 ChatMessage 行列表。

    """
    factory = get_session_factory()
    async with factory() as session:
        runs_stmt = select(ProjectRun.id).where(ProjectRun.session_id == session_id)
        if exclude_run_id:
            runs_stmt = runs_stmt.where(ProjectRun.id != exclude_run_id)
        runs_result = await session.execute(runs_stmt)
        run_ids = [r[0] for r in runs_result.all()]

        if not run_ids:
            return []

        msgs_stmt = (
            select(ChatMessage)
            .where(ChatMessage.run_id.in_(run_ids))
            .order_by(ChatMessage.created_at)
        )
        msgs_result = await session.execute(msgs_stmt)
        return list(msgs_result.scalars().all())
