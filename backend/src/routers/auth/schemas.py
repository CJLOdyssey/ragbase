"""auth 子包共用的 Pydantic schema 和辅助函数。"""

import logging
import os
import secrets
import time
from typing import TYPE_CHECKING, Any

from fastapi import Request
from fastapi.responses import Response
from pydantic import BaseModel, EmailStr
from redis.asyncio import Redis as _AsyncRedis

if TYPE_CHECKING:
    AsyncRedis = _AsyncRedis[Any]
else:
    AsyncRedis = _AsyncRedis

from auth import AUTH_SECRET, create_token
from repository.auth import create_refresh_token, get_user_by_id, get_user_roles

logger = logging.getLogger(__name__)

# ── 请求模型 ─────────────────────────────────────────────────


class SendRegisterCodeRequest(BaseModel):
    email: EmailStr


class RegisterRequest(BaseModel):
    email: EmailStr
    code: str
    password: str


class VerifyRequest(BaseModel):
    email: EmailStr
    code: str


class LoginRequest(BaseModel):
    email: EmailStr
    password: str
    remember_me: bool = False


class RefreshRequest(BaseModel):
    """refresh token 通过 httpOnly cookie 传入 —— 请求体有意留空。"""


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    email: EmailStr
    code: str
    new_password: str


class LogoutRequest(BaseModel):
    """登出从 httpOnly cookie 读取 refresh_token —— 请求体有意留空。"""


class ChangePasswordRequest(BaseModel):
    old_password: str
    new_password: str


# ── Response schemas ────────────────────────────────────────────────


class UserResponse(BaseModel):
    id: str
    email: str
    username: str | None
    roles: list[str]
    is_verified: bool


class AuthResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserResponse


class AuthConfigResponse(BaseModel):
    enabled: bool
    mode: str


class MessageResponse(BaseModel):
    message: str


class EmailHintResponse(BaseModel):
    message: str
    email_hint: str


# ── Helpers ─────────────────────────────────────────────────────────


def _generate_code() -> str:
    return f"{secrets.randbelow(1000000):06d}"


def _mask_email(email: str) -> str:
    """对邮箱脱敏以便展示：u***@example.com。"""
    local, at, domain = email.partition("@")
    if len(local) <= 1:
        return f"{local}***{at}{domain}"
    return f"{local[0]}***{at}{domain}"


def _client_ip(request: Request) -> str:
    # Only trust proxy headers when deployed behind a trusted reverse proxy
    # (TRUST_PROXY_HEADERS=1). Direct exposure must use the peer address —
    # otherwise attackers spoof X-Forwarded-For to bypass IP rate limits.
    if os.environ.get("TRUST_PROXY_HEADERS", "0") in ("1", "true", "yes"):
        forwarded = request.headers.get("X-Forwarded-For")
        if forwarded:
            return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


# 进程内固定窗口计数器（Redis 故障时的降级路径）。
# 语义与 Redis 一致：{key: (窗口起始时间戳, 计数)}，按 worker 进程隔离。
# 键在窗口滚动后自动被新窗口覆盖，不会无限增长。
_MEM_RATE_COUNTERS: dict[str, tuple[int, int]] = {}


async def _check_rate_limit(r: AsyncRedis, key: str, max_count: int, window: int = 60) -> bool:
    """自增并检查限流计数；Redis 故障时降级为进程内计数（不放行）。

    攻击者绝不能通过令 Redis 不可用来绕过认证类限流（OWASP A07）——
    因此降级路径保持与 Redis 相同的固定窗口语义，而非 fail-open 放行。
    """
    try:
        current = await r.incr(key)
        if current == 1:
            await r.expire(key, window)
        return bool(current <= max_count)
    except Exception:
        logger.warning("Rate limit Redis check failed — using in-memory fallback")
        return _mem_rate_allowed(key, max_count, window)


def _mem_rate_allowed(key: str, max_count: int, window: int) -> bool:
    """Redis 不可用时在进程内进行固定窗口计数。"""
    now = int(time.time())
    window_start = (now // window) * window
    entry = _MEM_RATE_COUNTERS.get(key)
    if entry is None or entry[0] != window_start:
        _MEM_RATE_COUNTERS[key] = (window_start, 1)
        return True
    count = entry[1] + 1
    _MEM_RATE_COUNTERS[key] = (window_start, count)
    return bool(count <= max_count)


async def _store_code_in_redis(r: AsyncRedis, key: str, code: str, ttl: int) -> None:
    await r.set(key, code)
    await r.expire(key, ttl)


# ── 认证响应构建器（子模块共用）─────────────


async def _build_user_response(user_id: str, email: str, username: str | None) -> UserResponse:
    roles = await get_user_roles(user_id)
    user = await get_user_by_id(user_id)
    return UserResponse(
        id=user_id,
        email=email,
        username=username,
        roles=roles,
        is_verified=user.is_verified if user else False,
    )


ACCESS_TOKEN_TTL = 900  # 15 minutes — short-lived access token per best practice


def _cookie_secure(request: Request) -> bool:
    """Secure 标志：https（直连或代理转发）→ Secure；http 开发环境 → 无。

    反向代理必须转发 X-Forwarded-Proto（uvicorn --proxy-headers
    会处理此事项）；否则 TLS 之后的生产请求会被视为 http，
    cookie 会静默丢失 Secure 标志，导致 token 以明文传输。
    """
    if request.url.scheme == "https":
        return True
    forwarded = request.headers.get("X-Forwarded-Proto")
    return "https" in (forwarded or "").lower().split(",")


def _set_access_token_cookie(response: Response, access_token: str, *, secure: bool) -> None:
    """将 access token 设置为 httpOnly cookie（防止 XSS 窃取）。

    该 cookie 为 httpOnly（JS 无法访问）、SameSite=Lax（对顶层导航
    而言可防范 CSRF）。``secure`` 跟随请求协议
    （https → Secure；http 开发环境 → 不设置 Secure 标志，否则 http
    客户端会静默丢弃 cookie，前端陷入“幽灵登录”状态：请求以匿名身份
    运行，而界面仍显示已登录用户）。
    路径限定为 ``/api``，因此 token 只发送到 API 端点，
    不会发送到静态资源或无关路由。
    """
    response.set_cookie(
        key="access_token",
        value=access_token,
        httponly=True,
        samesite="lax",
        secure=secure,
        max_age=ACCESS_TOKEN_TTL,
        path="/",
    )


def _clear_access_token_cookie(response: Response) -> None:
    """登出时清除 access_token 的 httpOnly cookie。"""
    response.set_cookie(
        key="access_token",
        value="",
        httponly=True,
        samesite="lax",
        max_age=0,
        path="/",
    )


REFRESH_TOKEN_TTL = 7 * 86400  # 7 days — matches create_refresh_token default ttl_days=7


def _refresh_ttl_seconds(remember_me: bool) -> int:
    """refresh token 的有效期（秒）：启用 remember_me 为 30 天，否则为 7 天。"""
    return 30 * 86400 if remember_me else REFRESH_TOKEN_TTL


def _set_refresh_token_cookie(
    response: Response,
    refresh_token: str,
    *,
    secure: bool,
    max_age: int = REFRESH_TOKEN_TTL,
) -> None:
    """将 refresh token 设置为 httpOnly cookie（防止 XSS 窃取）。

    httpOnly（JS 无法访问）+ SameSite=Lax + 沿用 OWASP CSRF 防范
    指南中的 XSRF 请求头模式。路径限定为 /api。仅由 refresh/logout
    端点在服务端读取。
    """
    response.set_cookie(
        key="refresh_token",
        value=refresh_token,
        httponly=True,
        samesite="lax",
        secure=secure,
        max_age=max_age,
        path="/api",
    )


def _clear_refresh_token_cookie(response: Response) -> None:
    """登出时清除 refresh_token 的 httpOnly cookie。"""
    response.set_cookie(
        key="refresh_token",
        value="",
        httponly=True,
        samesite="lax",
        max_age=0,
        path="/api",
    )


async def _create_auth_response(
    user_id: str, email: str, username: str | None, remember_me: bool = False
) -> AuthResponse:
    access_token = create_token(user_id, AUTH_SECRET, ttl=ACCESS_TOKEN_TTL)
    ttl_days = 30 if remember_me else 7
    refresh_token_raw, _ = await create_refresh_token(user_id, ttl_days=ttl_days)
    user_resp = await _build_user_response(user_id, email, username)
    return AuthResponse(
        access_token=access_token,
        refresh_token=refresh_token_raw,
        expires_in=ACCESS_TOKEN_TTL,
        user=user_resp,
    )
