"""Session、ChatRun、MemoryEntry、ChatMessage ORM 模型。"""


from datetime import UTC, datetime
from uuid import uuid4

from core.base import Base
from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship


class SessionDB(Base):
    __tablename__ = "sessions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    title: Mapped[str] = mapped_column(String(256), default="新对话")
    user_id: Mapped[str] = mapped_column(String(128), default="default", index=True)
    is_pinned: Mapped[bool] = mapped_column(Boolean, default=False, server_default="f")
    knowledge_base_ids: Mapped[list[str] | None] = mapped_column(
        JSONB().with_variant(JSON, "sqlite"),
        nullable=True,
        default=list,
        server_default="[]",
        comment="KB IDs bound to this chat session for RAG retrieval",
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        onupdate=lambda: datetime.now(UTC),
    )

    runs: Mapped[list["ChatRun"]] = relationship(
        back_populates="session",
        cascade="all, delete-orphan",
        order_by="ChatRun.created_at",
    )
    memories: Mapped[list["MemoryEntry"]] = relationship(
        back_populates="session",
        cascade="all, delete-orphan",
        order_by="MemoryEntry.created_at",
    )


class ChatRun(Base):
    __tablename__ = "chat_runs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    session_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("sessions.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    question: Mapped[str] = mapped_column(Text, nullable=False)
    answer: Mapped[str] = mapped_column(Text, default="", server_default="")
    status: Mapped[str] = mapped_column(
        String(32),
        default="pending",
        server_default="pending",
        comment="pending|running|completed|error",
    )
    parent_run_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("chat_runs.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
        comment="Edit-regenerate chain: the run whose answer this run replaces",
    )
    question_versions: Mapped[str | None] = mapped_column(
        Text, nullable=True, comment="JSON array of prior user-message edits"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        onupdate=lambda: datetime.now(UTC),
    )

    session: Mapped["SessionDB | None"] = relationship(back_populates="runs")
    messages: Mapped[list["ChatMessage"]] = relationship(
        back_populates="run",
        cascade="all, delete-orphan",
        order_by="ChatMessage.created_at",
    )


class MemoryEntry(Base):
    __tablename__ = "memory_entries"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    session_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("sessions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    run_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("chat_runs.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    summary: Mapped[str] = mapped_column(String(512), nullable=False)
    details: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
    )

    session: Mapped["SessionDB"] = relationship(back_populates="memories")


class ChatMessage(Base):
    __tablename__ = "chat_messages"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    run_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("chat_runs.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    role: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="assistant",
        server_default="assistant",
        comment="user|assistant",
    )
    content: Mapped[str] = mapped_column(Text, nullable=False)
    thinking: Mapped[str | None] = mapped_column(Text, nullable=True)
    sources: Mapped[str | None] = mapped_column(
        Text, nullable=True, comment="JSON array of RAG citation sources"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
    )

    run: Mapped["ChatRun"] = relationship(back_populates="messages")
