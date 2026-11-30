"""请求体大小限制中间件 —— 以 413 拒绝过大的请求。

采用纯 ASGI 实现，以避免 Starlette BaseHTTPMiddleware 缓冲整个请求体。
"""

from __future__ import annotations

from core.env import env_int
from starlette.types import ASGIApp, Receive, Scope, Send

# 10 MiB default.
_MAX_BODY = env_int("MAX_REQUEST_BODY_SIZE", 10_485_760)


class RequestSizeLimitMiddleware:
    """拒绝请求体过大的纯 ASGI 中间件。

    在处理请求体前先读取 Content-Length 请求头。不带 Content-Length
    的分块传输请求不会被拦截（已记录此限制）。
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        headers = dict(scope.get("headers", []))
        content_length = headers.get(b"content-length")
        if content_length is not None:
            try:
                size = int(content_length)
                if size > _MAX_BODY:
                    await self._respond_413(send)
                    return
            except (ValueError, TypeError):
                pass

        await self.app(scope, receive, send)

    async def _respond_413(self, send: Send) -> None:
        body = b'{"detail":"Request entity too large"}'
        await send({
            "type": "http.response.start",
            "status": 413,
            "headers": [
                (b"content-type", b"application/json"),
                (b"content-length", str(len(body)).encode()),
            ],
        })
        await send({"type": "http.response.body", "body": body})
