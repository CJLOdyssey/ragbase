"""AuditLogDB、AttachmentDB、KnowledgeItemDB、KnowledgeBaseDB 及日志 ORM 模型。"""


from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

from core.base import Base
from sqlalchemy import JSON, Boolean, DateTime, Float, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column


class AuditLogDB(Base):
    """管理员审计日志 —— 记录管理类 CRUD 操作（无会话外键）。

    ``user_name``/``client_ip``/``user_agent``/``request_id`` 承载请求身份信息，
    由 AuthMiddleware 通过 ``core.audit.set_audit_context`` 填充。
    """

    __tablename__ = "audit_logs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    action: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    entity_type: Mapped[str] = mapped_column(String(32), nullable=False)
    entity_name: Mapped[str] = mapped_column(String(255), default="")
    detail: Mapped[str] = mapped_column(Text, default="")
    user_name: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    client_ip: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    user_agent: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    request_id: Mapped[str] = mapped_column(String(36), default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        index=True,
    )

class AttachmentDB(Base):
    __tablename__ = "attachments"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    session_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("sessions.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
        comment="Null until bound to a run's session (pre-upload before first message)",
    )
    user_id: Mapped[str | None] = mapped_column(
        String(128), nullable=True, index=True,
        comment="Uploader; ownership check for pre-session attachments",
    )
    run_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    filename: Mapped[str] = mapped_column(String(256), nullable=False)
    content_type: Mapped[str] = mapped_column(String(128), default="application/octet-stream")
    size_bytes: Mapped[int] = mapped_column(Integer, default=0)
    storage_path: Mapped[str] = mapped_column(String(512), nullable=False)
    extracted_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
    )


class KnowledgeBaseDB(Base):
    """知识库 —— 知识条目的逻辑分组（多 KB 隔离）。"""

    __tablename__ = "knowledge_bases"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    user_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(256), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    embed_model: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
        comment="Bound embedding model — vectors in this KB share one space; "
        "NULL only on legacy rows (global resolution until first edit)",
    )
    parser_config: Mapped[dict[str, Any] | None] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"),
        nullable=True,
        comment="Chunking parameters {chunk_size, overlap} applied at (re)index; "
        "NULL = engine defaults. Changing it invalidates the KB's vectors",
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        onupdate=lambda: datetime.now(UTC),
    )


class KnowledgeItemDB(Base):
    """用户级知识条目库（区别于会话级附件）。"""

    __tablename__ = "knowledge_items"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    user_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(256), nullable=False)
    knowledge_item_type: Mapped[str] = mapped_column(String(32), default="document")
    format: Mapped[str | None] = mapped_column(
        String(16), nullable=True, comment="File extension: pdf, docx, png, etc."
    )
    size_bytes: Mapped[int] = mapped_column(Integer, default=0)
    storage_path: Mapped[str] = mapped_column(String(512), nullable=False)
    source: Mapped[str] = mapped_column(
        String(16), default="upload", comment="upload | url — B/C: sharepoint, s3, db, dir"
    )
    source_ref: Mapped[str | None] = mapped_column(
        Text, nullable=True, comment="URL for source=url; connector-native ref for B/C sources"
    )
    knowledge_base_id: Mapped[str | None] = mapped_column(
        String(36), nullable=True, index=True, comment="Optional KB grouping"
    )
    usage_count: Mapped[int] = mapped_column(Integer, default=0)
    indexed: Mapped[bool] = mapped_column(Boolean, default=False)
    index_status: Mapped[str] = mapped_column(
        String(16),
        default="pending",
        server_default="pending",
        nullable=False,
        comment="pending | queued | processing | indexed | failed",
    )
    index_error: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
        comment="Last indexing failure reason (persisted terminal state); NULL = no failure",
    )
    index_retry_count: Mapped[int] = mapped_column(
        Integer,
        default=0,
        server_default="0",
        nullable=False,
        comment="Consecutive automatic indexing failures (reset on success/manual retry)",
    )
    index_next_retry_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
        comment="Earliest time the sweep may retry a failed index job",
    )
    tags: Mapped[list[str]] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"),
        default=list,
        server_default="[]",
        comment="User-curated labels; injected into chunk tags at index time",
    )
    parse_config: Mapped[dict[str, Any] | None] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"),
        nullable=True,
        comment="Parsing params snapshot used by the last import; reused on rebuild/retry",
    )
    raw_text_length: Mapped[int | None] = mapped_column(
        Integer,
        nullable=True,
        comment="Parsed raw text length from the last successful parse (FastGPT rawTextLength)",
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        onupdate=lambda: datetime.now(UTC),
    )


class FeedbackLog(Base):
    """回答质量反馈 —— 在线评估回路的入口通道。"""

    __tablename__ = "feedback_logs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    run_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    user_id: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    rating: Mapped[str] = mapped_column(String(8), nullable=False)
    query: Mapped[str | None] = mapped_column(Text, nullable=True)
    answer: Mapped[str | None] = mapped_column(Text, nullable=True)
    sources: Mapped[str | None] = mapped_column(
        Text, nullable=True, comment="JSON array of RAG citation sources at rating time"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )


class FeedbackReviewDB(Base):
    """对差评的人工分流 —— 供 golden-set 评估 pipeline 使用。

    每条反馈对应一条复核记录（feedback_id 唯一）。状态流转：
    pending → resolved | dismissed。``root_cause`` 是枚举，
    后续会成为评估案例的类别。
    """

    __tablename__ = "feedback_reviews"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    feedback_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("feedback_logs.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
    )
    user_id: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    root_cause: Mapped[str | None] = mapped_column(String(32), nullable=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(
        String(16),
        default="pending",
        server_default="pending",
        comment="pending|resolved|dismissed",
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        onupdate=lambda: datetime.now(UTC),
    )


class RetrievalLogDB(Base):
    """仅追加的检索活动日志（OWASP LLM08 —— 取证 + 质量）。

    每个用户问题在检索边界写入一次；刻意不提供更新/删除路径
    （审计所需的不可变性）。
    """

    __tablename__ = "retrieval_logs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    user_id: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    session_id: Mapped[str | None] = mapped_column(String(36), nullable=True, index=True)
    run_id: Mapped[str | None] = mapped_column(
        String(36),
        nullable=True,
        index=True,
        comment="project_runs.id — enables log-to-conversation replay",
    )
    query: Mapped[str] = mapped_column(Text, nullable=False)
    top_k: Mapped[int] = mapped_column(Integer, default=5)
    rerank: Mapped[bool] = mapped_column(Boolean, default=False)
    min_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    latency_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    hit_count: Mapped[int] = mapped_column(Integer, default=0)
    sources: Mapped[str | None] = mapped_column(
        Text, nullable=True, comment="JSON array of {knowledge_item_id, knowledge_item_name, similarity, text}"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC), index=True
    )

    # 监控按用户与时间窗过滤，游标分页按 (created_at, id) 定位；
    # 复合索引一次满足过滤与定位，无需回表扫描已翻过的行。
    __table_args__ = (
        Index(
            "ix_retrieval_logs_user_created_id", "user_id", "created_at", "id"
        ),
    )


class HealthScoreSnapshotDB(Base):
    """每小时的综合健康分快照（错误预算模型）。

    由 Celery beat 任务 ``tasks.registry.health_snapshot`` 写入，
    使监控页面无需依赖仪表盘轮询即可绘制分数趋势。
    ``factors`` 是由 {key, score, weight} 组成的 JSON 数组。
    """

    __tablename__ = "health_score_snapshots"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    user_id: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    score: Mapped[int | None] = mapped_column(Integer, nullable=True)
    factors: Mapped[str | None] = mapped_column(
        Text, nullable=True, comment="JSON array of {key, score, weight}"
    )
    window_hours: Mapped[int] = mapped_column(Integer, default=24)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC), index=True
    )


class ShadowRetrievalLogDB(Base):
    """O4：仅追加的影子检索日志（变体配置对比）。

    设置 RAG_SHADOW_VARIANTS 后，每个用户问题写入一次；镜像
    retrieval_logs 并附加变体标签。单独存放，使影子回放绝不会
    污染 retrieval_logs / 在线监控指标。
    """

    __tablename__ = "shadow_retrieval_logs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    user_id: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    session_id: Mapped[str | None] = mapped_column(String(36), nullable=True, index=True)
    query: Mapped[str] = mapped_column(Text, nullable=False)
    top_k: Mapped[int] = mapped_column(Integer, default=5)
    rerank: Mapped[bool] = mapped_column(Boolean, default=False)
    min_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    latency_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    hit_count: Mapped[int] = mapped_column(Integer, default=0)
    sources: Mapped[str | None] = mapped_column(
        Text, nullable=True, comment="JSON array of {knowledge_item_id, knowledge_item_name, similarity, text}"
    )
    variant: Mapped[str] = mapped_column(String(256), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC), index=True
    )


class OcrPageCacheDB(Base):
    """PDF 页级 OCR 结果缓存：同一文件、同一页、同一模型只识别一次。"""

    __tablename__ = "ocr_page_cache"
    __table_args__ = (
        UniqueConstraint("file_hash", "page_index", "model", name="uq_ocr_page_cache_key"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    file_hash: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    page_index: Mapped[int] = mapped_column(Integer, nullable=False)
    model: Mapped[str] = mapped_column(String(128), nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC)
    )
