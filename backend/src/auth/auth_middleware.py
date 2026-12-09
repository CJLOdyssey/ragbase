"""在受保护路由上校验 JWT 令牌的 FastAPI 中间件。"""

from datetime import UTC, datetime, timedelta
from typing import Any, cast

from core.infra.logging_config import get_logger
from fastapi import Request
from fastapi.responses import JSONResponse, Response
from starlette.middleware.base import BaseHTTPMiddleware

from auth.auth_jwt import AUTH_SECRET, decode_jwt
from auth.auth_rbac import PUBLIC_PATHS, PUBLIC_PREFIXES

logger = get_logger(__name__)


def _unauthorized_response(request: Request) -> JSONResponse:
    """统一认证失败响应，并阻止下游以匿名/未知身份继续处理。"""
    request.state.is_authenticated = False
    request.state.user_invalid_token = True
    return JSONResponse(
        status_code=401,
        content={
            "detail": {
                "error": {"code": "AUTH_001", "message": "未登录或会话已过期"}
            }
        },
    )


class AuthMiddleware(BaseHTTPMiddleware):
    """在受保护路由上校验 JWT 令牌的 FastAPI 中间件。"""

    async def dispatch(self, request: Request, call_next: Any) -> Response:
        """对入站请求校验 JWT token。"""
        # 公共路径跳过鉴权
        path = request.url.path
        if path in PUBLIC_PATHS or path.startswith(PUBLIC_PREFIXES):
            return cast(Response, await call_next(request))

        # 从 Authorization 请求头或 httpOnly Cookie 中提取令牌。
        # 刻意不支持 URL 查询参数 `?token=`（令牌不得泄漏到访问日志、
        # Referer 或浏览器历史记录中）。
        auth_header = request.headers.get("Authorization", "")
        token = (
            auth_header[7:]
            if auth_header.startswith("Bearer ")
            else request.cookies.get("access_token", "")
        )

        client_ip = request.client.host if request.client else "?"
        user_agent = request.headers.get("user-agent", "")[:255]
        request_id = str(getattr(request.state, "request_id", "") or "")

        # 本请求的审计身份 —— 一旦得知用户即填充，使 log_audit 调用点无需传递请求上下文。
        from core.audit import set_audit_context

        set_audit_context(client_ip=client_ip, user_agent=user_agent, request_id=request_id)

        # 无 token → 返回 401
        if not token:
            logger.warning("Auth missing token | client=%s | path=%s", client_ip, path)
            return _unauthorized_response(request)

        payload = decode_jwt(token, AUTH_SECRET)
        if payload is None:
            logger.warning(
                "Auth token rejected | client=%s | path=%s",
                client_ip, path,
            )
            return _unauthorized_response(request)

        user_id = payload.get("sub")
        if not isinstance(user_id, str) or not user_id:
            logger.warning("Auth token missing valid sub | client=%s | path=%s", client_ip, path)
            return _unauthorized_response(request)

        # 校验用户仍存在：用户合并/删除后旧 JWT 的 sub 已失效
        try:
            from repository.auth import get_user_by_id

            user = await get_user_by_id(user_id)
        except Exception:
            logger.warning(
                "Auth user lookup failed | user_id=%s | client=%s",
                user_id, client_ip,
                exc_info=True,
            )
            return _unauthorized_response(request)

        if user is None:
            logger.warning(
                "Auth token user not found | user_id=%s | client=%s | path=%s",
                user_id, client_ip, path,
            )
            return _unauthorized_response(request)

        # 将用户信息附加到请求状态
        request.state.user_id = user_id
        request.state.is_authenticated = True
        set_audit_context(
            user_name=user.username,
            client_ip=client_ip,
            user_agent=user_agent,
            request_id=request_id,
        )

        # 最近活跃时间：按用户节流（默认 5 分钟）落库，避免每个请求都写一行。
        # 该副作用失败不影响主请求，因此只记录调试日志。
        try:
            from repository.auth import touch_last_active

            last_active = user.last_active_at
            if last_active is not None and last_active.tzinfo is None:
                last_active = last_active.replace(tzinfo=UTC)
            if last_active is None or datetime.now(UTC) - last_active > timedelta(minutes=5):
                await touch_last_active(user_id)
        except Exception:
            logger.debug("last_active update skipped | user_id=%s", user_id, exc_info=True)

        return cast(Response, await call_next(request))
