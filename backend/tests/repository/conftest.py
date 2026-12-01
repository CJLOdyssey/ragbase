"""Repository 测试 fixtures。

提供内存 SQLite 数据库，用于快速、隔离的 repository 测试。
对 ``backend.core.infra.database._async_session_factory`` 打猴子补丁，
使 repository 函数（使用 ``get_session_factory()``）自动针对测试数据库运行。

Strategy:
  - 会话作用域引擎（创建一次，所有测试复用）。
  - 函数作用域 autouse ``_setup_db`` 在每个测试前删除并重建所有表，
    使每个测试都从干净状态开始，且工厂始终指向会话引擎。
"""


import pytest
from _global_state import patch_test_globals
from core.infra.database import Base
from sqlalchemy.ext.asyncio import (
    async_sessionmaker,
    create_async_engine,
)


@pytest.fixture(scope="session")
async def db_engine():
    """创建包含所有表的内存 SQLite 引擎（会话作用域）。"""
    engine = create_async_engine("sqlite+aiosqlite://", echo=False)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    yield engine

    await engine.dispose()


@pytest.fixture(autouse=True)
async def _setup_db(db_engine):
    """将全局会话工厂指向测试引擎；退出时恢复。

    在每个测试函数之前运行——删除所有表并重建，
    再通过统一的快照/恢复辅助函数将 ``_async_session_factory``
    重新绑定到会话引擎，确保任何改动都不会泄漏到 teardown 之后。
    """
    factory = async_sessionmaker(db_engine, expire_on_commit=False)
    with patch_test_globals(db={"_async_session_factory": factory}):
        async with db_engine.begin() as conn:
            await conn.run_sync(Base.metadata.drop_all)
            await conn.run_sync(Base.metadata.create_all)
        yield
