"""数据库引擎和会话工厂，带慢查询检测。"""

import asyncio
import os
import time
from collections.abc import AsyncIterator
from typing import Any

from core.base import Base
from core.env import load_dotenv
from core.infra.logging_config import get_logger
from core.infra.metrics import db_pool_active, db_pool_overflow
from sqlalchemy import (
    event,
    text,
)
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import NullPool, Pool

logger = get_logger(__name__)

# 超过该阈值（秒）的查询记录为警告
SLOW_QUERY_THRESHOLD = 0.5

# 加载 .env 作为回退——绝不覆盖已设置的环境变量，避免测试
# fixture 被 backend/.env 静默覆盖。
load_dotenv()

DATABASE_URL = os.environ.get(
    "DATABASE_URL",
    "postgresql+asyncpg://postgres:postgres@localhost:5433/ragbase",
)

_async_engine: AsyncEngine | None = None
_engine_loop: asyncio.AbstractEventLoop | None = None
_async_session_factory: async_sessionmaker[AsyncSession] | None = None
_factory_loop: asyncio.AbstractEventLoop | None = None

# 只有原生异步驱动会把连接绑定到事件循环（asyncpg）；
# sqlite/psycopg2（同步方言）不得触发按循环重建引擎——
# sqlite :memory: 每个连接都是全新的空库，测试中重建引擎
# 会丢掉所有表。
_LOOP_BOUND_DRIVER = "asyncpg" in DATABASE_URL


def _current_loop() -> asyncio.AbstractEventLoop | None:
    try:
        return asyncio.get_running_loop()
    except RuntimeError:
        return None

def _attach_slow_query_listeners(engine: AsyncEngine) -> None:
    @event.listens_for(engine.sync_engine, "before_cursor_execute")
    def _before_execute(
        conn: Any, cursor: Any, statement: Any, parameters: Any, context: Any, executemany: Any
    ) -> None:
        conn.info.setdefault("_query_start", []).append(time.time())

    @event.listens_for(engine.sync_engine, "after_cursor_execute")
    def _after_execute(conn: Any, cursor: Any, statement: Any, parameters: Any, context: Any, executemany: Any) -> None:
        start = conn.info["_query_start"].pop()
        elapsed = time.time() - start
        if elapsed > SLOW_QUERY_THRESHOLD:
            # 截断长语句，避免日志刷屏
            stmt = statement[:300] if isinstance(statement, str) else str(statement)[:300]
            logger.warning(
                "Slow query (%.2fs): %s",
                elapsed, stmt,
            )

def _sample_pool_metrics(pool: Any) -> None:
    """采样连接池水位，超出常驻连接数的部分记为溢出。"""
    try:
        checkedout = int(pool.checkedout())
        size = getattr(pool, "size", None)
        base = int(size()) if callable(size) else checkedout
        db_pool_active.set(checkedout)
        db_pool_overflow.set(max(0, checkedout - base))
    except Exception:
        logger.warning("连接池指标采样失败", exc_info=True)


def _attach_pool_metrics(engine: AsyncEngine) -> None:
    """在连接借出与归还时刷新 Gauge。"""
    pool = engine.sync_engine.pool
    if not isinstance(pool, Pool):
        return
    event.listen(pool, "checkout", lambda *args: _sample_pool_metrics(pool))
    event.listen(pool, "checkin", lambda *args: _sample_pool_metrics(pool))


def get_async_engine() -> AsyncEngine:
    """返回绑定到当前事件循环的异步引擎。

    Celery 的线程池会在全新的 ``asyncio.run()`` 循环中运行每个任务；
    在更早的循环上创建的 asyncpg 引擎被复用时会报 "attached to a
    different loop" 错误。当运行中的循环发生变化时重新创建引擎。
    """
    global _async_engine, _engine_loop
    loop = _current_loop()
    if _async_engine is None or (_LOOP_BOUND_DRIVER and loop is not None and loop is not _engine_loop):
        if _async_engine is not None:
            logger.info("async engine loop changed — recreating (thread-per-task)")
        pool_size = int(os.environ.get("DATABASE_POOL_SIZE", "20"))
        max_overflow = int(os.environ.get("DATABASE_POOL_OVERFLOW", "10"))
        kwargs: dict[str, object] = dict(echo=False)
        if pool_size == 0:
            kwargs["poolclass"] = NullPool
        else:
            kwargs["poolclass"] = None
            kwargs["pool_size"] = pool_size
            kwargs["max_overflow"] = max_overflow
            kwargs["pool_pre_ping"] = True
            kwargs["pool_recycle"] = 3600
        _async_engine = create_async_engine(DATABASE_URL, **kwargs)
        _attach_slow_query_listeners(_async_engine)
        _attach_pool_metrics(_async_engine)
        _engine_loop = loop
    return _async_engine


def get_session_factory() -> async_sessionmaker[AsyncSession]:
    """返回绑定到当前事件循环的会话工厂。"""
    global _async_session_factory, _factory_loop
    loop = _current_loop()
    if _async_session_factory is None or (_LOOP_BOUND_DRIVER and loop is not None and loop is not _factory_loop):
        _async_session_factory = async_sessionmaker(get_async_engine(), expire_on_commit=False)
        _factory_loop = loop
    return _async_session_factory

async def init_db() -> None:
    """首次运行时初始化数据库表。

    使用幂等的 create_all() —— 仅创建尚不存在的表。
    对于已有数据的生产环境部署，
    请改用 Alembic 迁移：

        alembic upgrade head

    迁移历史见 alembic/versions/。
    """
    # 延迟注册 checkpoint 模型，避免循环导入
    # 延迟注册 checkpoint 模型，避免循环导入；导入本身即完成模型注册。
    from checkpoint import CheckpointDB  # noqa: F401 — side-effect import：注册进 Base.metadata

    engine = get_async_engine()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        # 为 `sessions.kind` 字段出现之前创建的旧库做临时补列处理
        # （全新部署由 Alembic 负责该字段）。
        await conn.execute(
            text(
                """
            DO $$ BEGIN
                IF NOT EXISTS (
                    SELECT 1 FROM information_schema.columns
                    WHERE table_name = 'sessions' AND column_name = 'kind'
                ) THEN
                    ALTER TABLE sessions ADD COLUMN kind VARCHAR(16) NOT NULL DEFAULT 'normal';
                END IF;
            END $$;
        """
            )
        )
        # 为 `users.last_active_at` 出现之前创建的旧库做临时补列处理
        # （全新部署由 Alembic 迁移 p9g3n037 负责该字段）。
        await conn.execute(
            text(
                """
            DO $$ BEGIN
                IF NOT EXISTS (
                    SELECT 1 FROM information_schema.columns
                    WHERE table_name = 'users' AND column_name = 'last_active_at'
                ) THEN
                    ALTER TABLE users ADD COLUMN last_active_at TIMESTAMPTZ;
                END IF;
            END $$;
        """
            )
        )

    from core.seed import seed_default_roles_and_admin
    await seed_default_roles_and_admin()


async def get_session() -> AsyncIterator[AsyncSession]:
    """产出数据库会话的异步生成器（FastAPI Depends）。"""
    factory = get_session_factory()
    async with factory() as session:
        yield session

# ── 向后兼容的再导出 ─────────────────────────────────────
# 所有 ORM 模型已迁移到 backend.orm 包。
# 这些导入保证 `from core.infra.database import XxxDB` 仍然可用。
from orm import (  # noqa: F401 — 向后兼容再导出：`from core.infra.database import XxxDB` 口径不变
    AttachmentDB,
    AuditLogDB,
    ChatMessage,
    FeedbackLog,
    FeedbackReviewDB,
    HealthScoreSnapshotDB,
    KBExportJobDB,
    KBImportItemMapDB,
    KBImportJobDB,
    KeyUsageLog,
    KnowledgeBaseDB,
    KnowledgeItemDB,
    MemoryEntry,
    MonitoringSettingsDB,
    ProjectRun,
    PromptDB,
    RefreshTokenDB,
    RetrievalLogDB,
    RoleDB,
    SessionDB,
    UserApiKey,
    UserDB,
    UserRoleDB,
    VersionDB,
)

__all__ = [
    "KnowledgeItemDB", "AttachmentDB", "AuditLogDB",
    "FeedbackLog", "FeedbackReviewDB", "HealthScoreSnapshotDB",
    "ChatMessage", "KeyUsageLog",
    "KnowledgeBaseDB",
    "KBExportJobDB", "KBImportItemMapDB", "KBImportJobDB",
    "MemoryEntry", "MonitoringSettingsDB", "ProjectRun",
    "PromptDB", "RefreshTokenDB", "RetrievalLogDB",
    "RoleDB", "SessionDB",
    "UserApiKey",
    "UserDB", "UserRoleDB", "VersionDB",
]
