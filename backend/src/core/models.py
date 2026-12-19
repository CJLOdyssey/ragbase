"""全应用共享的 Pydantic 数据模型。"""

from datetime import datetime

from pydantic import BaseModel, Field


class MemoryEntryItem(BaseModel):
    """为会话上下文检索存储的记忆条目。"""

    id: str
    role: str = "assistant"
    content_type: str = Field(..., pattern=r"^(content|decision)$")
    summary: str
    details: str
    created_at: datetime


class AttachmentResponse(BaseModel):
    """API 返回的附件元数据。"""

    id: str
    session_id: str | None = None
    run_id: str | None = None
    filename: str
    content_type: str = "application/octet-stream"
    size_bytes: int = 0
    has_extracted_text: bool = False
    created_at: datetime | None = None


class SessionSummary(BaseModel):
    """用于列表视图的轻量会话摘要。"""

    id: str
    title: str
    kind: str = "normal"
    run_count: int = 0
    is_pinned: bool = False
    knowledge_base_ids: list[str] = Field(default_factory=list)
    created_at: str | None = None
    updated_at: str | None = None


class RunSummary(BaseModel):
    """用于会话详情视图的轻量 run 摘要。"""

    id: str
    session_id: str | None = None
    requirement: str
    answer: str = ""
    status: str = "pending"
    parent_run_id: str | None = None
    requirement_versions: list[str] | None = None
    created_at: str | None = None
    updated_at: str | None = None
    messages: list["MessageItem"] = Field(default_factory=list)
    attachments: list["AttachmentResponse"] = Field(default_factory=list)


class MessageItem(BaseModel):
    """API 返回的一条聊天消息条目。"""

    id: str
    role: str
    sender_name: str
    content: str
    thinking: str | None = None
    round_number: int = 1
    created_at: str | None = None


class RunDetail(RunSummary):
    """详细 run 视图 —— 继承 RunSummary 的 ``messages``/``attachments``。"""


class MemoryItem(BaseModel):
    """API 返回的一条记忆条目。"""

    id: str
    role: str = "assistant"
    content_type: str
    summary: str
    details: str = ""
    created_at: str | None = None


class SessionDetailResponse(BaseModel):
    """完整会话详情响应，包含 runs 和 memories。"""

    id: str
    title: str
    kind: str = "normal"
    knowledge_base_ids: list[str] = Field(default_factory=list)
    created_at: str | None = None
    updated_at: str | None = None
    runs: list[RunSummary] = Field(default_factory=list)
    memories: list[MemoryItem] = Field(default_factory=list)
