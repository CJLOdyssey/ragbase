"""知识库归档导出/导入测试的隔离数据库与上传目录。"""
from __future__ import annotations

import pytest
from core.infra.database import Base
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine


@pytest.fixture(scope="session")
async def db_engine():
    engine = create_async_engine("sqlite+aiosqlite://", echo=False)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield engine
    await engine.dispose()


@pytest.fixture(autouse=True)
async def _setup_db(db_engine, tmp_path, monkeypatch):
    import core.infra.database as db_mod

    factory = async_sessionmaker(db_engine, expire_on_commit=False)
    old_factory = db_mod._async_session_factory
    old_engine = db_mod._async_engine
    db_mod._async_session_factory = factory
    db_mod._async_engine = db_engine
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path / "uploads"))
    async with db_engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)
    yield
    db_mod._async_session_factory = old_factory
    db_mod._async_engine = old_engine
