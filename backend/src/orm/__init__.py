"""按领域拆分的 ORM 模型定义。

"""

from core.base import Base

# Import from domain files
from orm.auth import RefreshTokenDB, RoleDB, UserDB, UserRoleDB
from orm.infra import (
    AttachmentDB,
    AuditLogDB,
    FeedbackLog,
    FeedbackReviewDB,
    HealthScoreSnapshotDB,
    KBExportJobDB,
    KBImportItemMapDB,
    KBImportJobDB,
    KnowledgeBaseDB,
    KnowledgeItemDB,
    OcrPageCacheDB,
    RetrievalLogDB,
    ShadowRetrievalLogDB,
)
from orm.key import KeyUsageLog, UserApiKey
from orm.monitoring import MonitoringSettingsDB
from orm.prompt_db import PromptDB
from orm.session import ChatMessage, MemoryEntry, ProjectRun, SessionDB

__all__ = [
    "Base",
    "KnowledgeItemDB",
    "OcrPageCacheDB",
    "AttachmentDB",
    "AuditLogDB",
    "ChatMessage",
    "FeedbackLog",
    "FeedbackReviewDB",
    "HealthScoreSnapshotDB",
    "KBExportJobDB",
    "KBImportItemMapDB",
    "KBImportJobDB",
    "KeyUsageLog",
    "KnowledgeBaseDB",
    "MemoryEntry",
    "MonitoringSettingsDB",
    "ProjectRun",
    "PromptDB",
    "RefreshTokenDB",
    "RetrievalLogDB",
    "RoleDB",
    "SessionDB",
    "ShadowRetrievalLogDB",
    "UserApiKey",
    "UserDB",
    "UserRoleDB",
]
