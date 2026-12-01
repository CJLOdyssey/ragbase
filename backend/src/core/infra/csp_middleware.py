"""Content-Security-Policy ASGI 中间件，用于纵深防御 XSS。

采用纯 ASGI 实现，以避免 Starlette BaseHTTPMiddleware 与 h11 的请求头编码问题。
"""

from __future__ import annotations

import os

from starlette.types import ASGIApp, Message, Receive, Scope, Send

# Sensible default: self-only for API responses. Override via CSP_POLICY env var
# for stricter rules (e.g. script-src, connect-src for frontend origins).
# Set to empty string to disable.
_DEFAULT_CSP = "default-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'self'"
CSP_POLICY = os.environ.get("CSP_POLICY", _DEFAULT_CSP).strip()


class CSPMiddleware:
    """添加 Content-Security-Policy 请求头的纯 ASGI 中间件。"""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        policy = CSP_POLICY
        if not policy:
            await self.app(scope, receive, send)
            return

        async def _send(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", []))
                if not any(k == b"content-security-policy" for k, _ in headers):
                    headers.append(
                        (b"content-security-policy", policy.encode("ascii"))
                    )
                message["headers"] = headers
            await send(message)

        await self.app(scope, receive, _send)
