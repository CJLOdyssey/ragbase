"""请求日志中间件 —— 记录每个 HTTP 请求的耗时、状态和请求元数据。"""

import time
import uuid
from collections.abc import Awaitable, Callable
from typing import Any

from core.infra.asgi import client_ip
from core.infra.logging_config import get_logger
from core.infra.metrics import (
    http_errors_total,
    http_request_duration_seconds,
    http_requests_total,
)
from observability import set_trace_id

logger = get_logger(__name__)

ASGIReceive = Callable[[], Awaitable[dict[str, Any]]]
ASGISend = Callable[[dict[str, Any]], Awaitable[None]]
Scope = dict[str, Any]

_EXEMPT_PREFIXES = ("/api/health", "/ws/", "/metrics")
# 指标端点自身不打点，避免抓取动作抬高请求数
_METRIC_EXEMPT_PREFIXES = ("/api/metrics", "/api/health", "/ws/")
# 这些路径绝不回显请求体——其中包含明文密钥
# （API key、密码），不得进入日志。
_BODY_EXEMPT_PREFIXES = ("/api/keys", "/api/auth")
_MAX_BODY_BYTES = 2 * 1024


def _format_duration(seconds: float) -> str:
    if seconds < 1.0:
        return f"{seconds * 1000:.0f}ms"
    return f"{seconds:.2f}s"


def _endpoint_label(scope: Scope) -> str:
    """用路由模板做标签；鉴权提前拒绝时用归一化路径兜底。"""
    route = scope.get("route")
    path = getattr(route, "path", None)
    if isinstance(path, str) and path:
        return path

    raw = scope.get("path", "") or "__unmatched__"
    parts = []
    for part in raw.split("/"):
        if (len(part) == 36 and part.count("-") == 4) or part.isdigit():
            parts.append("*")
        else:
            parts.append(part)
    return "/".join(parts)


def _record_http_metrics(
    scope: Scope, method: str, status: int, duration: float
) -> None:
    """记录一次请求的 RED 指标，度量异常不影响请求本身。"""
    if scope.get("path", "").startswith(_METRIC_EXEMPT_PREFIXES):
        return
    endpoint = _endpoint_label(scope)
    try:
        http_requests_total.labels(
            method=method, endpoint=endpoint, status=str(status)
        ).inc()
        http_request_duration_seconds.labels(
            method=method, endpoint=endpoint
        ).observe(duration)
        if status >= 400:
            http_errors_total.labels(
                method=method, endpoint=endpoint, status=str(status)
            ).inc()
    except Exception:
        logger.warning("HTTP 指标打点失败", exc_info=True)


class RequestLogMiddleware:
    """记录每个非豁免 HTTP 请求/响应周期的 ASGI 中间件。"""

    def __init__(self, app: Any) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: ASGIReceive, send: ASGISend) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path = scope.get("path", "")
        if path.startswith(_EXEMPT_PREFIXES):
            await self.app(scope, receive, send)
            return

        request_id = uuid.uuid4().hex[:12]
        scope.setdefault("state", {})["request_id"] = request_id
        set_trace_id(request_id)

        method = scope.get("method", "UNKNOWN")
        query_string = scope.get("query_string", b"").decode("utf-8", errors="replace")

        # 捕获请求体（有上限）以便诊断错误。
        body_chunks: list[bytes] = []

        async def _receive() -> dict[str, Any]:
            msg = await receive()
            if msg["type"] == "http.request":
                body_chunks.append(msg.get("body", b""))
            return msg

        headers = {k: v for k, v in scope.get("headers", [])}
        content_length = headers.get(b"content-length", b"").decode()
        ua = headers.get(b"user-agent", b"").decode("utf-8", errors="replace")[:120]

        # 记录入站请求（不含请求体——尚未读取）。
        qs = f"?{query_string}" if query_string else ""
        logger.info(
            "[REQ] %s | %s%s | client=%s | len=%s | ua=%s | rid=%s",
            method,
            path,
            qs,
            client_ip,
            content_length or "-",
            ua or "-",
            request_id,
        )

        # 包装 send 以捕获状态码与耗时。
        start = time.monotonic()
        status_code = 0

        async def _send(msg: dict[str, Any]) -> None:
            nonlocal status_code
            if msg["type"] == "http.response.start":
                status_code = msg.get("status", 0)
            await send(msg)

        try:
            await self.app(scope, _receive, _send)
        except Exception:
            duration = time.monotonic() - start
            _record_http_metrics(scope, method, 500, duration)
            logger.exception(
                "[REQ] %s %s | UNHANDLED | duration=%s | rid=%s",
                method,
                path,
                _format_duration(duration),
                request_id,
            )
            raise

        duration = time.monotonic() - start
        _record_http_metrics(scope, method, status_code, duration)

        # 构建用于错误日志的请求体（含密钥的路径绝不回显）。
        body_bytes = b"".join(body_chunks)
        body_for_log = body_bytes[:_MAX_BODY_BYTES].decode("utf-8", errors="replace")
        if len(body_bytes) > _MAX_BODY_BYTES:
            body_for_log += "... (truncated)"
        if path.startswith(_BODY_EXEMPT_PREFIXES):
            body_for_log = ""

        # 记录出站响应。
        log_level = logger.info if status_code < 500 else logger.error
        log_level(
            "[RES] %s %s → %d | duration=%s | rid=%s",
            method,
            path,
            status_code,
            _format_duration(duration),
            request_id,
        )

        # 客户端/服务端错误时附上请求体提示以便诊断。
        if 400 <= status_code < 500:
            logger.warning(
                "[RES] %s %s → %d | body[:500]=%s | rid=%s",
                method,
                path,
                status_code,
                body_for_log[:500],
                request_id,
            )
        elif status_code >= 500:
            logger.error(
                "[RES] %s %s → %d | body[:500]=%s | rid=%s",
                method,
                path,
                status_code,
                body_for_log[:500],
                request_id,
            )
