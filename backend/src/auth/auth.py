"""Auth 再导出中心。

聚合来自 JWT 原语、RBAC 依赖和中间件的公共 API，使
``from auth import X`` 继续可用。``__all__`` 定义了
auth 包对外暴露内容的唯一依据。
"""

from auth.auth_jwt import AUTH_SECRET, create_token, decode_jwt
from auth.auth_middleware import AuthMiddleware
from auth.auth_rbac import (
    PUBLIC_PATHS,
    PUBLIC_PREFIXES,
    CurrentUser,
    get_current_user,
    get_user_id,
    require_role,
)

__all__ = [
    "AUTH_SECRET",
    "AuthMiddleware",
    "PUBLIC_PATHS",
    "PUBLIC_PREFIXES",
    "CurrentUser",
    "create_token",
    "decode_jwt",
    "get_current_user",
    "get_user_id",
    "require_role",
]
