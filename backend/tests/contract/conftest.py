"""契约测试 fixtures——用于集成契约测试的共享 HTTP 客户端。"""

from __future__ import annotations

import os
from typing import Any

import httpx
import pytest
from tests.conftest import _USE_REAL_DB, _clear_rate_limits

#: ragbase 后端实际监听端口（systemd，见 AGENTS.md 端口表）。
BASE_URL = os.environ.get("E2E_BASE_URL", "http://localhost:8081")

CONTRACT_EMAIL = "admin@example.com"
CONTRACT_PASSWORD = "admin123"

#: 契约用例写入的占位密钥编号（仅为满足"已配置密钥"的前置检查，不发起真实外呼）。
CONTRACT_KEY_ID = "contract-placeholder-key"

_COOKIE_CACHE: httpx.Cookies | None = None


@pytest.fixture
async def contract_user_key():
    """在库中为契约账号准备一把占位密钥，用例结束后删除。

    契约环境没有真实密钥，创建 run 会因为"未配置 API Key"返回 400；
    这里直接写入一条本地加密的占位记录，让创建流程能走到 201 契约。
    """
    if not _USE_REAL_DB:
        pytest.skip("契约写库用例需 RAGBASE_TEST_REAL_DB=1 并连接真实数据库")
    from core.infra.database import UserApiKey, get_session_factory
    from core.infra.key_vault import encrypt_api_key
    from orm.auth import UserDB
    from sqlalchemy import delete, select

    factory = get_session_factory()
    async with factory() as session:
        user = (
            await session.execute(
                select(UserDB).where(UserDB.email == CONTRACT_EMAIL)
            )
        ).scalar_one_or_none()
        if user is None:
            pytest.skip("契约账号不存在，无法准备占位密钥")
        await session.execute(
            delete(UserApiKey).where(UserApiKey.id == CONTRACT_KEY_ID)
        )
        session.add(
            UserApiKey(
                id=CONTRACT_KEY_ID,
                user_id=user.id,
                provider="openai",
                capabilities=["llm"],
                label="契约占位密钥",
                encrypted_key=encrypt_api_key("sk-contract-placeholder"),
                models="",
                is_active=True,
            )
        )
        await session.commit()

    yield CONTRACT_KEY_ID

    async with factory() as session:
        await session.execute(
            delete(UserApiKey).where(UserApiKey.id == CONTRACT_KEY_ID)
        )
        await session.commit()


@pytest.fixture(autouse=True)
def _fresh_rate_limit() -> None:
    """每个契约用例前清限流键，避免多 worker 并发把 60/min 配额打满。"""
    _clear_rate_limits()


@pytest.fixture
async def contract_client() -> Any:
    """指向本地后端的 httpx.AsyncClient（真实 HTTP）。

    函数作用域：pytest-asyncio 为每个测试单独运行事件循环，
    若使用会话作用域的异步客户端，会在已关闭的循环上做收尾
    （"Event loop is closed" teardown 错误）。

    鉴权 cookie 每个会话获取一次并缓存——契约测试不得每个测试都登录
    （真实限流器会让整个运行返回 429）。
    """
    cookies: httpx.Cookies | None = _obtain_cookies()

    async with httpx.AsyncClient(base_url=BASE_URL, timeout=30) as client:
        if cookies:
            client.cookies.update(cookies)
        yield client


def _obtain_cookies() -> httpx.Cookies | None:
    """以预置管理员身份登录（rbac 模式）；按会话缓存鉴权 cookie。"""
    global _COOKIE_CACHE
    if _COOKIE_CACHE is not None:
        return _COOKIE_CACHE

    try:
        resp = httpx.post(
            f"{BASE_URL}/api/auth/login",
            json={"email": CONTRACT_EMAIL, "password": CONTRACT_PASSWORD},
            timeout=5,
        )
        if resp.status_code == 200:
            _COOKIE_CACHE = resp.cookies
            return _COOKIE_CACHE
    except Exception:
        pass

    _COOKIE_CACHE = httpx.Cookies()
    return None
