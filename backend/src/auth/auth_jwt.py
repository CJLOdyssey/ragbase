"""通过 PyJWT 创建与校验 JWT 令牌（HS256）。

保留 PyJWT 之前简化 HMAC 令牌格式
``base64(user_id:ts:sig[:16])`` 的解码分支，使旧令牌仍然有效。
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

AUTH_SECRET = os.environ.get("AUTH_SECRET", "")


def _base64url_decode(data: str) -> bytes:
    """解码 base64url 编码字符串，并自动补齐 padding。"""
    rem = len(data) % 4
    if rem:
        data += "=" * (4 - rem)
    return base64.urlsafe_b64decode(data)


def decode_jwt(token: str, secret: str) -> dict[str, Any] | None:
    """解码并校验 JWT 令牌。

    有效时返回 payload 字典，否则返回 None。
    标准令牌由 PyJWT 校验（HS256，并强制检查头部 alg）。
    简化版旧令牌回退到旧 HMAC 校验。
    """
    if not secret:
        return None

    parts = token.split(".")
    if len(parts) == 3:
        try:
            return jwt.decode(
                token,
                secret,
                algorithms=["HS256"],
                options={"require": ["exp"], "verify_exp": True},
            )
        except Exception as exc:
            # Expected outcome for attacker-supplied tokens — log the reason
            # without a stack trace to avoid log flooding on auth probing.
            logger.warning("JWT decode rejected: %s", exc)
            return None

    # Legacy simplified token: base64url(user_id:ts:sig[:16])
    if len(parts) == 1:
        try:
            raw = _base64url_decode(token).decode()
            user_id, ts_str, provided_sig = raw.rsplit(":", 2)
            expected = hmac.new(
                secret.encode(),
                f"{user_id}:{ts_str}".encode(),
                hashlib.sha256,
            ).hexdigest()[:16]
            if not hmac.compare_digest(provided_sig, expected):
                return None
            if int(ts_str) < int(time.time()) - 86400:
                return None
            return {"sub": user_id, "iat": int(ts_str)}
        except (ValueError, UnicodeDecodeError):
            return None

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
