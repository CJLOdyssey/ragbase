"""共享的 run 创建限流器 —— 防范 OWASP LLM10 无限制资源消耗。

主 run 端点（``routers/runs.py``）和续写端点
（``routers/run_continue.py``）均使用它，使每个触发 LLM 的路由
都按统一预算对用户进行限流。

采用进程内时间窗；多实例部署需要共享存储（内存作用域的说明
见 ``SlidingWindowLimiter`` 附近）。
"""

import os

from core.rate_limit import SlidingWindowLimiter

run_limiter = SlidingWindowLimiter(
    max_calls=int(os.environ.get("RUN_RATE_LIMIT_PER_MIN", "6")),
    window_seconds=60,
)

__all__ = ["run_limiter"]
