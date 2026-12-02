"""Auth 包 —— JWT、RBAC、中间件和密码策略的公共 API。

调用方按需导入具名符号（``from auth import get_user_id``）；
显式的 ``__all__`` 保证命名空间不含子模块内部实现。
"""

from .auth import (
    AUTH_SECRET,
    PUBLIC_PATHS,
    PUBLIC_PREFIXES,
    AuthMiddleware,
    CurrentUser,
    create_token,
    decode_jwt,
    get_current_user,
    get_user_id,
    require_role,
)
from .password_policy import (
    COMMON_PASSWORDS,
    PasswordPolicy,
    PasswordRule,
    check_password,
    password_policy_error,
    policy,
    validate_password,
)

__all__ = [
    "AUTH_SECRET",
    "AuthMiddleware",
    "COMMON_PASSWORDS",
    "PUBLIC_PATHS",
    "PUBLIC_PREFIXES",
    "PasswordPolicy",
    "PasswordRule",
    "check_password",
    "password_policy_error",
    "CurrentUser",
    "create_token",
    "decode_jwt",
    "get_current_user",
    "get_user_id",
    "policy",
    "require_role",
    "validate_password",
]
