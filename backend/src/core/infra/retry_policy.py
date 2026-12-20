"""外呼重试策略：仅重试瞬时故障，尊重 Retry-After，指数退避带抖动。"""

from __future__ import annotations

import email.utils
import random
from datetime import UTC, datetime

import httpx

TRANSIENT_STATUS_CODES = frozenset({408, 425, 429, 500, 502, 503, 504})
MAX_RETRY_SLEEP_SECONDS = 30.0
_RETRYABLE_MESSAGE_TOKENS = (
    "timeout",
    "timed out",
    "connection",
    "network",
    "rate limit",
    "too many requests",
    "bad gateway",
    "service unavailable",
    "429",
    "500",
    "502",
    "503",
    "504",
)


def is_retryable_exception(exc: Exception) -> bool:
    """判断异常是否属于可重试的瞬时故障（网络/超时/限流/5xx）。"""
    if isinstance(exc, httpx.HTTPStatusError):
        return exc.response.status_code in TRANSIENT_STATUS_CODES
    if isinstance(
        exc,
        (
            httpx.TimeoutException,
            httpx.NetworkError,
            httpx.RemoteProtocolError,
            httpx.ConnectError,
            TimeoutError,
            ConnectionError,
        ),
    ):
        return True
    message = str(exc).lower()
    return any(token in message for token in _RETRYABLE_MESSAGE_TOKENS)


def parse_retry_after(value: str | None) -> float | None:
    """解析 Retry-After（秒数或 HTTP-date），返回非负等待秒数。"""
    if not value:
        return None
    raw = value.strip()
    try:
        return max(0.0, float(raw))
    except ValueError:
        pass
    try:
        parsed = email.utils.parsedate_to_datetime(raw)
    except (TypeError, ValueError):
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=UTC)
    return max(0.0, (parsed - datetime.now(UTC)).total_seconds())


def retry_delay_seconds(
    exc: Exception,
    attempt: int,
    *,
    base_seconds: float = 0.5,
    max_seconds: float = MAX_RETRY_SLEEP_SECONDS,
) -> float:
    """计算本次重试等待：优先 Retry-After，否则指数退避 + 25% 抖动。"""
    response = getattr(exc, "response", None)
    headers = getattr(response, "headers", None)
    if headers is not None:
        retry_after = parse_retry_after(
            headers.get("retry-after") or headers.get("Retry-After")
        )
        if retry_after is not None:
            return float(min(retry_after, max_seconds))
    base = max(0.0, base_seconds * (2**attempt))
    if base <= 0:
        return 0.0
    jitter = random.uniform(0, base * 0.25)
    return float(min(base + jitter, max_seconds))
