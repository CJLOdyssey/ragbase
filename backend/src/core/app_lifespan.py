"""应用生命周期 —— 启动任务、DB/Redis 初始化和优雅关闭。"""

from __future__ import annotations

import asyncio
import contextlib
import gc
import os
import platform
from pathlib import Path
from typing import TYPE_CHECKING

from broker import BROKER_URL, REDIS_URL, close_redis, get_redis
from observability.startup_guard import mark_started, mark_stopped, record_crash

from core.config import load_config
from core.env import env_int
from core.infra.database import DATABASE_URL, get_session_factory, init_db
from core.infra.events import Events, bus
from core.infra.logging_config import get_logger

if TYPE_CHECKING:
    from fastapi import FastAPI

logger = get_logger(__name__)


# 辅助函数


def _mask_url(url: str) -> str:
    """对连接 URL 中的凭据打码，便于安全记录日志。"""
    if "@" in url:
        userinfo, rest = url.split("@", 1)
        return f"{userinfo.split(':')[0]}:***@{rest}"
    return url


def _env(key: str, default: str = "") -> str:
    return os.environ.get(key, default)


def _add(lines: list[str], fmt: str, *args: object) -> None:
    lines.append("[LIFECYCLE] " + (fmt % args))


# 启动报告


def _startup_report() -> list[str]:
    lines: list[str] = []
    lines.append("[LIFECYCLE] === Application Starting ===")
    _add(
        lines,
        "runtime: python=%s | platform=%s | pid=%d",
        platform.python_version(),
        platform.platform(terse=True),
        os.getpid(),
    )
    _add(lines, "auth: mode=rbac | enabled=true")
    _add(
        lines, "rate_limit: %s req/%ss",
        _env("RATE_LIMIT", "60"), _env("RATE_LIMIT_WINDOW", "60"),
    )
    _add(lines, "cors_origin: %s", _env("CORS_ORIGIN", "not set (dev defaults)"))
    _add(
        lines,
        "model: %s | base_url: %s",
        _env("OPENAI_MODEL", "deepseek-v4-flash"),
        _env("OPENAI_BASE_URL", "not set"),
    )
    _add(lines, "database_url: %s", _mask_url(DATABASE_URL))
    _add(lines, "redis_url: %s", _mask_url(REDIS_URL))
    _add(lines, "celery_broker: %s", _mask_url(BROKER_URL))
    _add(
        lines, "email: backend=%s | from=%s",
        _env("EMAIL_BACKEND", "log"), _env("EMAIL_FROM", "not set"),
    )
    _add(
        lines, "upload_dir: %s",
        _env("UPLOAD_DIR", str(Path(__file__).resolve().parents[1] / "uploads")),
    )
    _add(
        lines, "logging: format=%s | level=%s",
        _env("LOG_FORMAT", "text"), _env("LOG_LEVEL", "INFO"),
    )
    has_deepseek = bool(_env("DEEPSEEK_API_KEY"))
    has_openai = bool(_env("OPENAI_API_KEY"))
    if has_deepseek or has_openai:
        _add(lines, "api_key: configured (deepseek=%s | openai=%s)", has_deepseek, has_openai)
    else:
        lines.append("[LIFECYCLE] api_key: not set (BYOK)")
    lines.append("[LIFECYCLE] === Startup config complete ===")
    return lines


# 数据库初始化


async def _do_init_db() -> None:
    await init_db()
    from sqlalchemy import text

    factory = get_session_factory()
    async with factory() as session:
        await session.execute(text("SELECT 1"))
        logger.info("[LIFECYCLE] database connection verified")


async def _init_database() -> None:
    logger.info("[LIFECYCLE] initializing database...")
    try:
        await _do_init_db()
    except Exception as e:
        logger.warning("[LIFECYCLE] database init skipped: %s", e)


async def _check_redis() -> None:
    logger.info("[LIFECYCLE] verifying Redis connection...")
    try:
        r = get_redis()
        pong = bool(await r.ping())
        logger.info("[LIFECYCLE] redis ping=%s", pong)
    except Exception as e:
        logger.warning("[LIFECYCLE] redis unavailable (pub/sub will fail): %s", e)


# 生命周期


async def startup(app: FastAPI) -> None:
    """应用启动时运行 —— 配置、GC、DB、Redis。"""
    load_config()

    # 生产环境必须在任何后台任务或外部连接启动前
    # 先具备两个由外部管理的密钥。其他环境继续使用
    # 测试或本地配置注入的密钥。
    if os.environ.get("RAGBASE_ENV", "development") == "production":
        from core.infra.key_vault import get_required_secret

        for variable in ("AUTH_SECRET", "KEY_VAULT_SECRET"):
            try:
                get_required_secret(variable)
            except ValueError as exc:
                raise RuntimeError(
                    f"{variable} must be set to at least 32 characters — refusing "
                    "to start production with a missing/weak secret (CWE-798 / OWASP A07)."
                ) from exc

    # 注意：已移除 PR_SET_PDEATHSIG，因为它会在
    # 父 shell 退出时（`nohup uvicorn ... &` 或 Makefile 目标）杀死后端。
    # 外部清理（启动脚本的 pkill、_kill_stuck_child_processes）
    # 改为负责处理孤儿进程。

    startup_log = _startup_report()
    for line in startup_log:
        logger.info("%s", line)

    # 事件总线可观测性——以 DEBUG 级别记录所有事件。
    def _log_event(event: str, **kw: object) -> None:
        logger.debug("[EVENT] %s %s", event, kw)

    for ev in (Events.RUN_CREATED, Events.AGENT_CONFIG_CHANGED, Events.KEY_CREATED, Events.KEY_DELETED):
        bus.on(ev, _log_event)

    # 周期性垃圾回收
    gc.set_threshold(1000, 10, 10)

    async def _periodic_gc() -> None:
        while True:
            try:
                await asyncio.sleep(env_int("GC_INTERVAL", 60))
                collected = gc.collect()
                if collected:
                    logger.info("GC collected %d objects", collected)
            except asyncio.CancelledError:
                break
            except Exception:
                logger.exception("Periodic GC failed, continuing...")

    app.state.gc_task = asyncio.create_task(_periodic_gc())

    # 定期清理可观测性事件的保留期
    _retention_days = env_int("OBSERVABILITY_RETENTION_DAYS", 30)

    async def _periodic_retention() -> None:
        from observability.store import get_store

        while True:
            try:
                await asyncio.sleep(3600)  # 每小时执行一次
                store = get_store()
                deleted = store.cleanup(retention_days=_retention_days)
                if deleted > 0:
                    logger.info(
                        "[RETENTION] cleaned up %d observability events older than %d days",
                        deleted, _retention_days,
                    )
            except asyncio.CancelledError:
                break
            except Exception:
                logger.exception("Observability retention cleanup failed, continuing...")

    app.state.retention_task = asyncio.create_task(_periodic_retention())

    # 数据库与 Redis
    try:
        await _init_database()
        await _check_redis()
        # 向量表结构在启动阶段备好，避免首个请求同步建表
        try:
            from rag.rag_store import ensure_vector_schema

            await ensure_vector_schema()
            logger.info("[LIFECYCLE] vector schema ready")
        except Exception as exc:  # noqa: BLE001 — 启动探针失败只降级告警，不得中断启动
            logger.warning("[LIFECYCLE] vector schema unavailable: %s", exc)

        # 向量维度自检：EMBEDDING_DIM / 模型原生维度 / 表列宽不一致时拒绝启动，
        # 把「迁移没跑」「模型维度小于目标维度」暴露在启动阶段而不是入库 500。
        from rag.rag_dimension_guard import verify_embedding_dimensions

        await verify_embedding_dimensions()
        mark_started()
    except Exception as exc:
        record_crash(exc)
        raise


async def shutdown(app: FastAPI) -> None:
    """应用关闭时运行 —— 取消 GC + retention、停止标记。"""
    for attr in ("gc_task", "retention_task"):
        task = getattr(app.state, attr, None)
        if task:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError, asyncio.TimeoutError):
                await asyncio.wait_for(task, timeout=5)
    # 取消正在进行的密钥连通性后台刷新
    pending = getattr(app.state, "pending_key_tasks", None)
    if pending:
        for task in list(pending):
            task.cancel()
        for task in list(pending):
            with contextlib.suppress(asyncio.CancelledError, asyncio.TimeoutError):
                await asyncio.wait_for(task, timeout=3)
    from observability.store import get_store

    get_store().close()
    await close_redis()
    mark_stopped()
    logger.info("[LIFECYCLE] shutting down — app=%s | pid=%d", app.title, os.getpid())
