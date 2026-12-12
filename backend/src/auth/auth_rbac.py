"""RBAC 用户类型、依赖注入与公开路由配置。

提供 ``CurrentUser``、``get_current_user``、``require_role``、``get_user_id``，
以及常量 ``PUBLIC_PATHS`` / ``PUBLIC_PREFIXES``。
"""

from dataclasses import dataclass, field
from typing import Any

from core.infra.logging_config import get_logger
from fastapi import Depends, HTTPException, Request, status

from auth.auth_jwt import AUTH_SECRET, decode_jwt

logger = get_logger(__name__)


# ── RBAC 数据类型 ────────────────────────────────────────────────────────────


@dataclass
class CurrentUser:
    """通过 FastAPI 依赖传递的已认证用户上下文。"""

    id: str = ""
    username: str = ""
    email: str = ""
    roles: list[str] = field(default_factory=list)


# ── RBAC 依赖 ────────────────────────────────────────────────────────────────


async def get_current_user(request: Request) -> CurrentUser:
    """FastAPI 依赖 —— 从 JWT 解析当前用户。

    当没有有效的 JWT token 时抛出 401。
    """
    # 优先使用中间件解析出的 user_id（由 AuthMiddleware 设置）
    user_id = getattr(request.state, "user_id", None)
    if not user_id:
        # AuthMiddleware 跳过 /api/auth/* 路由，因此在此处解码 JWT。
        token = request.cookies.get("access_token")
        if not token:
            auth_header = request.headers.get("Authorization", "")
            if auth_header.startswith("Bearer "):
                token = auth_header[7:]
        if token:
            payload = decode_jwt(token, AUTH_SECRET)
            if payload:
                user_id = payload.get("sub", "")

    if not user_id:
        logger.warning(
            "Auth missing token | client=%s",
            request.client.host if request.client else "?",
        )
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="未提供认证令牌")

    try:
        from repository.auth import get_user_by_id, get_user_roles

        user = await get_user_by_id(user_id)
        if user is not None:
            roles = await get_user_roles(user.id)
            logger.debug(
                "Auth user resolved | user=%s | roles=%s | client=%s",
                user.username, roles,
                request.client.host if request.client else "?",
            )
            return CurrentUser(
                id=user.id,
                username=user.username,
                email=user.email,
                roles=roles or ["member"],
            )
        logger.warning(
            "Auth user not found | user_id=%s", user_id,
        )
    except Exception:
        logger.warning("RBAC user lookup failed", exc_info=True)

    raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="用户不存在或令牌无效")


def require_role(*names: str) -> Any:
    """要求当前用户至少拥有指定角色中的一个。

    依赖工厂 —— 若均不匹配则返回 403。
    """

    def _role_checker(current_user: CurrentUser = Depends(get_current_user)) -> CurrentUser:  # noqa: B008 — FastAPI Depends 必须作默认参数
        if not any(r in current_user.roles for r in names):
            logger.warning(
                "Auth role denied | user=%s | roles=%s | required=%s",
                current_user.username, current_user.roles, list(names),
            )
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="权限不足")
        return current_user

    return _role_checker


# 免鉴权路由
PUBLIC_PATHS = {
    "/api/health",
    "/api/metrics",
    "/docs",
    "/openapi.json",
    "/redoc",
}
PUBLIC_PREFIXES = ("/ws/", "/api/auth/")


def get_user_id(request: Any) -> str:
    """从已认证请求中提取用户身份；无法证明身份时抛出 401。

    优先级：认证中间件（request.state.user_id）→ JWT cookie。
    """
    # 失效标记优先于所有身份来源，禁止回退或复用已失效身份。
    if getattr(request.state, "user_invalid_token", False):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="认证已失效，请重新登录")

    user_id = getattr(request.state, "user_id", None)
    if isinstance(user_id, str) and user_id:
        return user_id

    # 检查 httpOnly access_token Cookie（由登录/注册/验证/刷新接口设置）
    token = request.cookies.get("access_token")
    if token:
        payload = decode_jwt(token, AUTH_SECRET)
        if payload:
            uid = payload.get("sub")
            if isinstance(uid, str) and uid:
                return uid

    logger.warning("Unauthenticated ownership access | path=%s", request.url.path)
    raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="未提供有效认证令牌")
