"""安全响应头 ASGI 中间件 —— 针对常见 Web 攻击提供纵深防御。

为每个 HTTP 响应添加 X-Content-Type-Options、X-Frame-Options、
Strict-Transport-Security、Referrer-Policy 和 Permissions-Policy 响应头。

采用纯 ASGI 实现，以避免 Starlette BaseHTTPMiddleware 与 h11 的请求头编码问题。
"""

from __future__ import annotations

import os

from starlette.types import ASGIApp, Message, Receive, Scope, Send

# 合理默认值：nosniff + 禁止嵌套 + 一年 HSTS（含子域）+
# 严格 Referrer 策略 + 功能锁定（禁用摄像头/麦克风/定位等）。
# 可通过环境变量覆盖单个响应头。设为空字符串表示禁用。
# 注意：有意省略 X-XSS-Protection——OWASP 已将其标记为废弃
# 并建议不要设置（它本身就是 XSS 向量）。
_SECURE_HEADERS: list[tuple[bytes, bytes]] = [
    (b"x-content-type-options", b"nosniff"),
    (b"x-frame-options", b"DENY"),
    (b"strict-transport-security", b"max-age=31536000; includeSubDomains"),
    (b"referrer-policy", b"strict-origin-when-cross-origin"),
    (
        b"permissions-policy",
        b"camera=(), microphone=(), geolocation=(), payment=(), "
        b"usb=(), magnetometer=(), gyroscope=()",
    ),
]

# 逐头覆盖——将环境变量设为空字符串可跳过该响应头。
_ENV_OVERRIDES: dict[str, int] = {
    "X_CONTENT_TYPE_OPTIONS": 0,
    "X_FRAME_OPTIONS": 1,
    "STRICT_TRANSPORT_SECURITY": 2,
    "REFERRER_POLICY": 3,
    "PERMISSIONS_POLICY": 4,
}


class SecurityHeadersMiddleware:
    """为每个响应添加安全响应头的纯 ASGI 中间件。"""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        headers = _build_headers()

        async def _send(message: Message) -> None:
            if message["type"] == "http.response.start":
                # Preserve multi-value headers (e.g. multiple Set-Cookie) —
                # dict() collapsing would silently drop all but the last.
                existing = list(message.get("headers", []))
                existing_keys = {k for k, _ in existing}
                for k, v in headers:
                    if k not in existing_keys:
                        existing.append((k, v))
                message["headers"] = existing
            await send(message)

        await self.app(scope, receive, _send)


def _build_headers() -> list[tuple[bytes, bytes]]:
    result: list[tuple[bytes, bytes]] = []
    for key, idx in _ENV_OVERRIDES.items():
        val = os.environ.get(key)
        if val is not None:
            if val:
                result.append((_SECURE_HEADERS[idx][0], val.encode("ascii")))
            # 空字符串 → 跳过该响应头
        else:
            result.append(_SECURE_HEADERS[idx])
    return result
