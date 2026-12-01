"""基于 Redis 固定窗口计数器的按 IP 限流中间件。

Redis 故障时降级为进程内固定窗口计数器（语义相同，按 worker 隔离），
而非放行失败 —— 攻击者绝不能仅通过使 Redis 宕机就绕过所有限流
（OWASP A07）。
"""

import time
from typing import Any

from core.infra.asgi import client_ip
from core.infra.logging_config import get_logger

logger = get_logger(__name__)

# Default: 60 requests per 60 seconds per IP
DEFAULT_RATE = 60
DEFAULT_WINDOW = 60


class RateLimiter:
    """固定窗口限流器（以 Redis 为主，内存为回退）。

    作为 FastAPI 中间件使用：
        app.add_middleware(RateLimitMiddleware, rate=60, window_seconds=60)
    """

    def __init__(self, rate: int = DEFAULT_RATE, window_seconds: int = DEFAULT_WINDOW):
        self.rate = rate
        self.window = window_seconds
        # In-memory fallback counters: {key: (window_start_ts, count)}.
        # Bounded by the number of distinct clients per window — cleared on
        # each successful Redis path to avoid unbounded growth.
        self._mem: dict[str, tuple[int, int]] = {}

    async def is_allowed(self, key: str, rate_override: int | None = None) -> bool:
        """检查由 ``key`` 标识的请求是否在限流范围内。

        Args:
            key: 唯一标识符（客户端 IP、用户 ID 等）。
            rate_override: 可选的单次检查速率上限（覆盖实例默认值）。
        """
        limit = rate_override if rate_override is not None else self.rate
        try:
            from broker import get_redis

            r = get_redis()
            current = int(time.time())
            window_key = f"ratelimit:{key}:{current // self.window}"

            count = await r.incr(window_key)
            if count == 1:
                await r.expire(window_key, self.window + 1)

            # Redis is healthy — drop the stale in-memory fallback entry.
            self._mem.pop(key, None)
            return bool(count <= limit)
        except Exception:
            logger.warning("Rate limiter Redis check failed — using in-memory fallback")
            return self._mem_allowed(key, limit)

    def _mem_allowed(self, key: str, limit: int) -> bool:
        """Redis 不可用时在进程内进行固定窗口计数。"""
        now = int(time.time())
        window_start = (now // self.window) * self.window
        entry = self._mem.get(key)
        if entry is None or entry[0] != window_start:
            self._mem[key] = (window_start, 1)
            return True
        count = entry[1] + 1
        self._mem[key] = (window_start, count)
        return bool(count <= limit)


_rate_limiter = RateLimiter()

# 免限流的路径前缀：健康检查、指标端点与 WebSocket 升级请求。
# 指标端点由 Prometheus 抓取，抓取频率与业务流量共用配额会把采集端点
# 自己挡在门外，因此与健康检查同等待遇。
_RATE_LIMIT_EXEMPT_PREFIXES = ("/api/health", "/api/metrics", "/ws/")


class RateLimitMiddleware:
    """在每个请求上执行按 IP 限流的 ASGI 中间件。

    校验失败返回 429。健康检查、指标端点与 WebSocket 升级请求豁免。
    Redis 故障时降级为进程内固定窗口计数，超阈仍然拒绝。
    """

    def __init__(
        self,
        app: Any,
        rate: int = DEFAULT_RATE,
        window_seconds: int = DEFAULT_WINDOW,
    ) -> None:
        self.app = app
        self.limiter = RateLimiter(rate=rate, window_seconds=window_seconds)

    async def __call__(self, scope: Any, receive: Any, send: Any) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path = scope.get("path", "")

        # 跳过健康检查、指标端点和 WebSocket 升级请求。
        if path.startswith(_RATE_LIMIT_EXEMPT_PREFIXES):
            await self.app(scope, receive, send)
            return

        ip = client_ip(scope)
        allowed = await self.limiter.is_allowed(f"ip:{ip}")
        if not allowed:
            logger.warning(
                "Rate limit hit | client=%s | rate=%d/%ds | path=%s",
                ip, self.limiter.rate, self.limiter.window, path,
            )
            await self._rate_limited_response()(scope, receive, send)
            return

        await self.app(scope, receive, send)

    def _rate_limited_response(self) -> Any:
        from starlette.responses import JSONResponse

        return JSONResponse(
            status_code=429,
            content={"detail": "请求过于频繁，请稍后再试"},
        )
