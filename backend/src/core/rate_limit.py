"""面向消耗 LLM 的端点的按用户滑动窗口限流器（OWASP LLM10）。

仅进程内 —— 适用于单后端进程。多实例部署必须用共享存储（Redis）
支撑此限流；此为已知限制。
"""

import time
from collections import defaultdict, deque

# Above this many tracked keys, expired entries are swept on the next call.
_SWEEP_THRESHOLD = 10_000


class SlidingWindowLimiter:
    def __init__(self, max_calls: int, window_seconds: int) -> None:
        self.max_calls = max_calls
        self.window_seconds = window_seconds
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def allow(self, key: str, now: float | None = None) -> bool:
        """记录一次命中；窗口耗尽时返回 False。"""
        current = now if now is not None else time.monotonic()
        if len(self._hits) >= _SWEEP_THRESHOLD:
            self._sweep(current)

        hits = self._hits[key]
        cutoff = current - self.window_seconds
        while hits and hits[0] <= cutoff:
            hits.popleft()
        if not hits:
            # 删除空闲键，使其条目不跨时间窗残留，
            # 然后重新获取，使新命中登记到新条目下。
            self._hits.pop(key, None)
            hits = self._hits[key]
        if len(hits) >= self.max_calls:
            return False
        hits.append(current)
        return True

    def _sweep(self, current: float) -> None:
        """丢弃最近一次命中已落在窗口之外的所有 key。"""
        cutoff = current - self.window_seconds
        expired = [key for key, hits in self._hits.items() if not hits or hits[-1] <= cutoff]
        for key in expired:
            del self._hits[key]
