"""Checkpointer 工厂 —— 创建相应后端的 checkpointer。

支持的后端：
- ``memory``  —— 内存（不持久化，用于测试 / CI）
- ``sqlite``  —— 本地 SQLite 文件（默认）
- ``postgres`` —— 通过 ``langgraph-checkpoint-postgres`` 连接 PostgreSQL
"""

import os
from typing import Any

from core.infra.logging_config import get_logger
from langgraph.checkpoint.base import BaseCheckpointSaver
from langgraph.checkpoint.memory import MemorySaver

logger = get_logger(__name__)


def _resolve_backend(backend: str | None, dsn: str | None) -> tuple[str, str | None]:
    if backend is None:
        backend = os.environ.get("CHECKPOINTER_BACKEND", "sqlite")
    if dsn is None:
        dsn = os.environ.get("CHECKPOINTER_DSN")
    # 未显式设置 CHECKPOINTER_BACKEND 时，从 DSN 前缀自动推断后端：
    # 避免默认 sqlite 把 postgresql:// 连接串当成本地文件路径打开而报
    # 「unable to open database file」，导致 run 永久卡在 running。
    if not os.environ.get("CHECKPOINTER_BACKEND") and dsn and dsn.startswith(
        ("postgresql://", "postgres://")
    ):
        backend = "postgres"
    return backend, dsn


async def _create_checkpointer_async(backend: str, dsn: str | None) -> BaseCheckpointSaver[Any]:
    """根据后端配置创建 checkpointer。

    内部函数 —— 两个入口共用的异步逻辑。
    """
    if backend == "postgres":
        if not dsn:
            raise ValueError("CHECKPOINTER_DSN is required for postgres backend")
        logger.info("Creating AsyncPostgresSaver checkpointer")
        try:
            from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
        except ImportError as exc:
            raise ImportError(
                "Postgres checkpointer requires `langgraph-checkpoint-postgres` extra"
            ) from exc

        from psycopg import AsyncConnection
        from psycopg.rows import DictRow, dict_row

        conn = await AsyncConnection[DictRow].connect(
            dsn,
            autocommit=True,
            prepare_threshold=0,
            row_factory=dict_row,
        )
        saver = AsyncPostgresSaver(conn)
        await saver.setup()
        # 保留底层连接的引用，使 close_checkpointer()
        # 能够释放它——此前每次 run 都会泄漏一个物理 PG 连接。
        setattr(saver, "_ckpt_conn", conn)  # noqa: B010 — dynamic attr on BaseCheckpointSaver
        return saver

    if backend == "sqlite":
        if not dsn:
            dsn = "checkpoints.db"
        logger.info("Creating AsyncSqliteSaver checkpointer (dsn=%s)", dsn)
        try:
            import aiosqlite
            from langgraph.checkpoint.sqlite.aio import AsyncSqliteSaver
        except ImportError as exc:
            raise ImportError(
                "SQLite checkpointer requires `langgraph-checkpoint-sqlite` extra "
                "and `aiosqlite` package"
            ) from exc

        aconn = await aiosqlite.connect(dsn)
        sqlite_saver = AsyncSqliteSaver(aconn)
        setattr(sqlite_saver, "_ckpt_conn", aconn)  # noqa: B010 — dynamic attr on BaseCheckpointSaver
        return sqlite_saver

    logger.info("Creating MemorySaver checkpointer (in-memory, no persistence)")
    return MemorySaver()


def create_checkpointer(
    backend: str | None = None,
    dsn: str | None = None,
) -> BaseCheckpointSaver[Any]:
    """创建 checkpointer（同步包装 —— 适用于 CLI / 测试）。

    无参调用时，从环境变量读取 ``CHECKPOINTER_BACKEND`` 和
    ``CHECKPOINTER_DSN``。默认使用 SQLite。

    在异步上下文（Celery worker、FastAPI lifespan）中请改用
    ``create_checkpointer_async``。
    """
    import asyncio
    import concurrent.futures

    backend, dsn = _resolve_backend(backend, dsn)
    logger.info("Creating checkpointer for backend=%s", backend)

    if backend == "memory":
        return MemorySaver()

    # If no loop is running we can safely call asyncio.run().
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return asyncio.run(_create_checkpointer_async(backend, dsn))

    # Already inside a running loop — run in a fresh loop on another thread.
    with concurrent.futures.ThreadPoolExecutor(max_workers=1) as _pool:
        return _pool.submit(asyncio.run, _create_checkpointer_async(backend, dsn)).result()


async def create_checkpointer_async(
    backend: str | None = None,
    dsn: str | None = None,
) -> BaseCheckpointSaver[Any]:
    """异步 checkpointer 工厂 —— 可在运行中的事件循环内安全 await。

    在 Celery 任务和其他异步上下文中优先于
    ``create_checkpointer``，因为它避免了跨线程边界的
    开销和边界情况。
    """
    backend, dsn = _resolve_backend(backend, dsn)
    return await _create_checkpointer_async(backend, dsn)


async def close_checkpointer(saver: BaseCheckpointSaver[Any]) -> None:
    """关闭 checkpointer 的底层连接（如有）。

    Pipeline 每次运行都会创建新的 checkpointer（LangGraph graph
    按运行编译）；若不关闭，底层 psycopg/aiosqlite 连接会泄漏。
    ``MemorySaver`` 没有连接 —— 对其为空操作。
    """
    conn = getattr(saver, "_ckpt_conn", None)
    close = getattr(conn, "close", None) if conn is not None else None
    if close is None:
        return
    try:
        # aiosqlite 的 close() 是协程；psycopg AsyncConnection.close() 是同步方法。
        # 按返回值类型决定是否 await（同步/异步连接），避免 PG 连接泄漏。
        result = close()
        if hasattr(result, "__await__"):
            await result
    except Exception:
        logger.debug("checkpointer close failed", exc_info=True)
