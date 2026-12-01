"""通过 PyJWT 创建与校验 JWT 令牌（HS256）。

只接受标准 JWT（三段式、强制 ``exp``）；早期自研 HMAC 简化令牌
``base64(user_id:ts:sig[:16])`` 已废弃并被拒绝。
"""

import base64
import hashlib
import hmac
import os
import time
from typing import Any

import jwt
from core.infra.logging_config import get_logger

logger = get_logger(__name__)

AUTH_SECRET = get_required_secret("AUTH_SECRET")


def decode_jwt(token: str, secret: str) -> dict[str, Any] | None:
    """解码并校验 JWT 令牌。

    仅由 PyJWT 校验（HS256，强制检查头部 alg 与 ``exp``）；
    非三段式令牌（含已废弃的 legacy 简化令牌）一律拒绝。
    """
    if not secret:
        return None

    try:
        return jwt.decode(
            token,
            secret,
            algorithms=["HS256"],
            options={"require": ["exp"], "verify_exp": True},
        )
    except Exception as exc:
        # 这是攻击者构造令牌时的预期结果——只记录原因，
        # 不打印堆栈，避免频繁探测鉴权时把日志刷爆。
        logger.warning("JWT decode rejected: %s", exc)
        return None


def create_token(user_id: str, secret: str, ttl: int = 86400) -> str:
    """为给定 user_id 创建 HS256 JWT token。"""
    if not secret:
        # PyJWT >= 2.12 raises InvalidKeyError on empty key; guard like decode_jwt
        # so test environments without AUTH_SECRET don't explode.
        raise ValueError("AUTH_SECRET is empty — cannot create token")
    now = int(time.time())
    return jwt.encode(
        {"sub": user_id, "iat": now, "exp": now + ttl},
        secret,
        algorithm="HS256",
    )
