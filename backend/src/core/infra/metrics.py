"""Prometheus RED 指标，用于 HTTP 端点可观测性和应用级监控
（LLM 调用、工具调用、图执行）。"""

from prometheus_client import Counter, Gauge, Histogram, generate_latest
from starlette.responses import Response

# ── HTTP 层 RED 指标 ──────────────────────────────────────────────────

http_requests_total = Counter(
    "http_requests_total",
    "Total HTTP requests",
    labelnames=["method", "endpoint", "status"],
)

http_request_duration_seconds = Histogram(
    "http_request_duration_seconds",
    "HTTP request duration in seconds",
    labelnames=["method", "endpoint"],
    buckets=(0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10),
)

http_errors_total = Counter(
    "http_errors_total",
    "Total HTTP errors",
    labelnames=["method", "endpoint", "status"],
)

# ── 应用层指标 ──────────────────────────────────────────────

llm_requests_total = Counter(
    "llm_requests_total",
    "Total LLM API calls",
    labelnames=["model", "status"],
)

llm_request_duration_seconds = Histogram(
    "llm_request_duration_seconds",
    "LLM API call duration in seconds",
    labelnames=["model"],
    buckets=(0.1, 0.5, 1, 2, 5, 10, 20, 40, 60, 120),
)

llm_tokens_total = Counter(
    "llm_tokens_total",
    "Total tokens consumed by LLM calls",
    labelnames=["model", "type"],
)

embedding_calls_total = Counter(
    "embedding_calls_total",
    "Total embedding provider calls",
    labelnames=["kind"],
)

embedding_failures_total = Counter(
    "embedding_failures_total",
    "Total embedding provider calls that failed after retries",
    labelnames=["kind"],
)

rerank_calls_total = Counter(
    "rerank_calls_total",
    "Total rerank provider calls",
    labelnames=["status"],
)

# RAG 链路阶段耗时：按 leg 聚合可定位慢请求所在阶段
retrieval_leg_duration_seconds = Histogram(
    "retrieval_leg_duration_seconds",
    "RAG retrieval stage duration in seconds",
    labelnames=["leg"],
    buckets=(0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10),
)

embedding_duration_seconds = Histogram(
    "embedding_duration_seconds",
    "Embedding provider duration in seconds",
    labelnames=["kind"],
    buckets=(0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10),
)

rerank_duration_seconds = Histogram(
    "rerank_duration_seconds",
    "Rerank provider duration in seconds",
    labelnames=["status"],
    buckets=(0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10),
)

tool_invocations_total = Counter(
    "tool_invocations_total",
    "Total tool invocations",
    labelnames=["tool_name", "status"],
)

tool_invocation_duration_seconds = Histogram(
    "tool_invocation_duration_seconds",
    "Tool invocation duration in seconds",
    labelnames=["tool_name"],
    buckets=(0.01, 0.05, 0.1, 0.5, 1, 2, 5, 10, 30),
)

graph_runs_total = Counter(
    "graph_runs_total",
    "Total LangGraph runs",
    labelnames=["graph_type", "status"],
)

graph_run_duration_seconds = Histogram(
    "graph_run_duration_seconds",
    "Graph run duration in seconds",
    labelnames=["graph_type"],
    buckets=(1, 5, 10, 30, 60, 120, 300, 600),
)

graph_rounds_per_run = Histogram(
    "graph_rounds_per_run",
    "Agent loop rounds per graph run",
    labelnames=["graph_type"],
    buckets=(1, 2, 3, 5, 8, 12, 20, 35, 50),
)

stream_messages_dropped_total = Counter(
    "stream_messages_dropped_total",
    "Total stream messages dropped due to buffer overflow",
)

active_runs = Gauge(
    "active_runs",
    "Number of currently executing runs",
    labelnames=["graph_type"],
)

db_pool_active = Gauge(
    "db_pool_active",
    "Active database connections in pool",
)

db_pool_overflow = Gauge(
    "db_pool_overflow",
    "Overflow database connections in pool",
)


def metrics_endpoint() -> Response:
    """以文本格式返回 Prometheus 指标。"""
    return Response(content=generate_latest(), media_type="text/plain; charset=utf-8")

