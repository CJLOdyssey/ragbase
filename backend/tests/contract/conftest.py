"""契约测试 fixtures——用于集成契约测试的共享 HTTP 客户端。"""

from __future__ import annotations

import json
import os
import tempfile
import time
from pathlib import Path
from typing import Any

import httpx
import pytest
from tests.conftest import _USE_REAL_DB, _clear_rate_limits

#: ragbase 后端实际监听端口（systemd，见 AGENTS.md 端口表）。
BASE_URL = os.environ.get("E2E_BASE_URL", "http://localhost:8081")

CONTRACT_EMAIL = os.environ.get("E2E_CONTRACT_EMAIL", "admin@example.com")
#: 契约账号口令优先取环境变量：本地库改过密码后不必改代码，也不把真实口令写进仓库。
CONTRACT_PASSWORD = os.environ.get("E2E_CONTRACT_PASSWORD", "admin123")

#: 契约用例写入的占位密钥编号（仅为满足"已配置密钥"的前置检查，不发起真实外呼）。
CONTRACT_KEY_ID = "contract-placeholder-key"

_COOKIE_CACHE: httpx.Cookies | None = None

#: 跨 worker 共享的登录 cookie（xdist 下只登录一次，避免撞上登录限流）。
_COOKIE_PATH = Path(tempfile.gettempdir()) / "ragbase-contract-cookies.json"
_COOKIE_TTL = 600


@pytest.fixture
async def contract_user_key():
    """在库中为契约账号准备一把占位密钥，用例结束后删除。

    契约环境没有真实密钥，创建 run 会因为"未配置 API Key"返回 400；
    这里直接写入一条本地加密的占位记录，让创建流程能走到 201 契约。
    """
    if not _USE_REAL_DB:
        pytest.skip("契约写库用例需 RAGBASE_TEST_REAL_DB=1 并连接真实数据库")
    from core.infra.database import get_session_factory
    from core.infra.key_vault import encrypt_api_key
    from orm import UserApiKey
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
    """以预置管理员身份登录（rbac 模式）；多 worker 之间共享同一份 cookie。

    登录接口按邮箱限 5 次/分钟，xdist 每个 worker 各登一次会瞬间打满配额，
    后到的 worker 只能拿到 429，继而全量用例 401。
    因此这里把 cookie 落到临时文件：第一个 worker 登录，其余直接复用。
    """
    global _COOKIE_CACHE
    if _COOKIE_CACHE is not None:
        return _COOKIE_CACHE

    cached = _read_shared_cookies()
    if cached is not None:
        _COOKIE_CACHE = cached
        return _COOKIE_CACHE

    cookies = _login_once()
    if cookies is not None:
        _COOKIE_CACHE = cookies
        return _COOKIE_CACHE

    _COOKIE_CACHE = httpx.Cookies()
    return None


def _read_shared_cookies() -> httpx.Cookies | None:
    """读取其他 worker 刚登录得到的 cookie（10 分钟内有效）。"""
    try:
        payload = json.loads(_COOKIE_PATH.read_text(encoding="utf-8"))
        if time.time() - float(payload.get("ts", 0)) > _COOKIE_TTL:
            return None
        cookies = httpx.Cookies()
        for item in payload.get("cookies", []):
            cookies.set(
                item["name"], item["value"], domain=item.get("domain"), path=item.get("path", "/")
            )
        return cookies if len(cookies) > 0 else None
    except Exception:  # 文件不存在 / 半截写入 / 权限问题 —— 都退回自己登录
        return None


def _write_shared_cookies(cookies: httpx.Cookies) -> None:
    try:
        payload = {
            "ts": time.time(),
            "cookies": [{"name": c.name, "value": c.value, "domain": c.domain, "path": c.path} for c in cookies.jar],
        }
        tmp_path = _COOKIE_PATH.with_suffix(".tmp")
        tmp_path.write_text(json.dumps(payload), encoding="utf-8")
        tmp_path.replace(_COOKIE_PATH)
    except Exception:
        pass


def _login_once() -> httpx.Cookies | None:
    """登录一次；遇到 429 限流时短暂退避重试，避免整轮用例假失败。"""
    for attempt in range(4):
        try:
            resp = httpx.post(
                f"{BASE_URL}/api/auth/login",
                json={"email": CONTRACT_EMAIL, "password": CONTRACT_PASSWORD},
                timeout=5,
            )
        except Exception:
            return None
        if resp.status_code == 200:
            _write_shared_cookies(resp.cookies)
            return resp.cookies
        if resp.status_code == 429:
            time.sleep(15 * (attempt + 1))
            shared = _read_shared_cookies()
            if shared is not None:
                return shared
            continue
        # 401/423 等凭据或锁定问题：重试无意义，直接返回。
        return None
    return _read_shared_cookies()
