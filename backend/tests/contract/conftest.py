"""契约测试 fixtures——用于集成契约测试的共享 HTTP 客户端。"""

from __future__ import annotations

import os
from typing import Any

import httpx
import pytest

#: ragbase 后端实际监听端口（systemd，见 AGENTS.md 端口表）。
BASE_URL = os.environ.get("E2E_BASE_URL", "http://localhost:8081")

CONTRACT_EMAIL = "admin@example.com"
CONTRACT_PASSWORD = "admin123"

_COOKIE_CACHE: httpx.Cookies | None = None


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
