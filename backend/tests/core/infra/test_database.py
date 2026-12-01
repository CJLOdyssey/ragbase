"""backend.core.infra.database 测试 — 单例引擎与会话工厂。"""
from __future__ import annotations

from unittest.mock import MagicMock, patch

import core.infra.database as db_mod
import pytest
from core.infra.database import (
    SLOW_QUERY_THRESHOLD,
    _attach_slow_query_listeners,
    get_async_engine,
    get_session_factory,
)


@pytest.fixture(autouse=True)
def _restore_database_globals():
    """保存并恢复全局单例，避免测试间状态泄漏。"""
    saved_engine = db_mod._async_engine
    saved_factory = db_mod._async_session_factory
    saved_engine_loop = db_mod._engine_loop
    saved_factory_loop = db_mod._factory_loop
    yield
    db_mod._async_engine = saved_engine
    db_mod._async_session_factory = saved_factory
    db_mod._engine_loop = saved_engine_loop
    db_mod._factory_loop = saved_factory_loop


def test_slow_query_threshold_default() -> None:
    """SLOW_QUERY_THRESHOLD 为 0.5 秒。"""
    assert SLOW_QUERY_THRESHOLD == 0.5


def test_attach_slow_query_listeners_accepts_any_engine() -> None:
    """_attach_slow_query_listeners 可用于任何形似 engine 的对象。"""
    from sqlalchemy import create_engine

    real_engine = create_engine("sqlite://", echo=False)

    mock_engine = MagicMock()
    mock_engine.sync_engine = real_engine

    _attach_slow_query_listeners(mock_engine)

    # Listeners are attached (no exception = success)
    assert mock_engine.sync_engine is real_engine


@patch("core.infra.database.create_async_engine")
@patch("core.infra.database._attach_slow_query_listeners")
def test_get_async_engine_singleton(mock_attach: MagicMock, mock_create: MagicMock) -> None:
    """重复调用 get_async_engine 返回同一个引擎。"""
    db_mod._async_engine = None
    db_mod._async_session_factory = None

    mock_engine = MagicMock()
    mock_create.return_value = mock_engine

    engine1 = get_async_engine()
    engine2 = get_async_engine()

    assert engine1 is engine2  # same singleton
    assert mock_create.call_count == 1  # created only once
    mock_attach.assert_called_once_with(mock_engine)


@patch("core.infra.database.create_async_engine")
@patch("core.infra.database._attach_slow_query_listeners")
def test_get_async_engine_with_zero_pool_size(mock_attach: MagicMock, mock_create: MagicMock) -> None:
    """当 DATABASE_POOL_SIZE=0 时，poolclass 应为 NullPool。"""
    db_mod._async_engine = None
    db_mod._async_session_factory = None

    mock_engine = MagicMock()
    mock_create.return_value = mock_engine

    with patch.dict("os.environ", {"DATABASE_POOL_SIZE": "0"}):
        engine = get_async_engine()

    assert engine is mock_engine
    # 检查 create_async_engine 使用了 poolclass=NullPool
    kwargs = mock_create.call_args[1]
    from sqlalchemy.pool import NullPool

    assert kwargs.get("poolclass") is NullPool


@patch("core.infra.database.get_async_engine")
def test_get_session_factory(mock_get_engine: MagicMock) -> None:
    """get_session_factory 返回绑定到该引擎的会话工厂。"""
    db_mod._async_session_factory = None

    mock_engine = MagicMock()
    mock_get_engine.return_value = mock_engine

    factory = get_session_factory()
    assert factory is not None

    # 第二次调用返回同一个工厂
    factory2 = get_session_factory()
    assert factory2 is factory
    assert mock_get_engine.call_count == 1


@patch("core.infra.database.get_async_engine")
def test_get_async_engine_reuses_existing(mock_create: MagicMock) -> None:
    """若 _async_engine 已设置，get_async_engine 直接返回它，不再创建新的。"""
    mock_engine = MagicMock()
    db_mod._async_engine = mock_engine

    engine = get_async_engine()
    assert engine is mock_engine
    mock_create.assert_not_called()


def test_get_async_engine_with_pool_kwargs() -> None:
    """当 pool_size > 0 时，get_async_engine 传入 pool_size 和 max_overflow。"""
    db_mod._async_engine = None
    db_mod._async_session_factory = None

    mock_engine = MagicMock()
    env = {"DATABASE_POOL_SIZE": "5", "DATABASE_POOL_OVERFLOW": "3"}
    with patch("core.infra.database.create_async_engine", return_value=mock_engine) as mock_create, \
         patch("core.infra.database._attach_slow_query_listeners"), \
         patch.dict("os.environ", env, clear=False):
        engine = get_async_engine()

    assert engine is mock_engine
    _, kwargs = mock_create.call_args
    assert kwargs.get("pool_size") == 5
    assert kwargs.get("max_overflow") == 3


def test_re_exports_are_accessible() -> None:
    """所有 ORM 模型都从 database 模块重新导出。"""
    from core.infra.database import (
        AttachmentDB,
        ChatMessage,
        PromptDB,
        SessionDB,
        UserDB,
    )

    assert AttachmentDB is not None
    assert ChatMessage is not None
    assert PromptDB is not None
    assert SessionDB is not None
    assert UserDB is not None


def test_engine_recreated_across_loops(monkeypatch) -> None:
    """Celery 线程池为每个任务运行新的 asyncio.run() 循环；
    当运行中的循环变化时必须重建引擎（否则 asyncpg 会报
    "attached to a different loop" 错误）。"""
    import asyncio

    # Test env uses sqlite (sync dialect — no loop binding); force the asyncpg
    # code path the fix targets.
    monkeypatch.setattr(db_mod, "_LOOP_BOUND_DRIVER", True)
    db_mod._async_engine = None
    db_mod._engine_loop = None

    engines: list[object] = []

    async def _get_engine() -> object:
        with patch("core.infra.database.create_async_engine") as mock_create, \
             patch("core.infra.database._attach_slow_query_listeners"):
            mock_create.return_value = MagicMock()
            engine = get_async_engine()
            engines.append(engine)
            return engine

    e1 = asyncio.run(_get_engine())
    e2 = asyncio.run(_get_engine())
    assert e1 is not e2  # different loops → different engines
    assert len(engines) == 2

    # 同一事件循环仍返回单例。
    async def _twice() -> tuple[object, object]:
        return get_async_engine(), get_async_engine()

    a, b = asyncio.run(_twice())
    assert a is b
