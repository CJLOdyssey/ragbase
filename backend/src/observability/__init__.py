"""可观测性子系统 —— 事件存储、追踪与诊断。"""

from observability.handler import ObservabilityHandler as ObservabilityHandler
from observability.router import router as router  # noqa: F401  # DebugRouter 由 core.app 挂载
from observability.store import EventStore as EventStore
from observability.store import get_store as get_store
from observability.trace import current_trace_id as current_trace_id
from observability.trace import set_trace_id as set_trace_id
from observability.trace import span as span
