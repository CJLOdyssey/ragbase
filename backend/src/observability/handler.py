"""将日志记录持久化为可观测性事件的日志处理器。"""

import logging
import time
import traceback

from observability.schema import Event
from observability.store import get_store
from observability.trace import current_trace_id


class ObservabilityHandler(logging.Handler):
    """将记录写入事件存储的日志处理器。"""

    def emit(self, record: logging.LogRecord) -> None:
        try:
            evt = Event(
                trace_id=current_trace_id(),
                level=record.levelname,
                message=record.getMessage(),
                logger=record.name,
                timestamp=time.time(),
                span_id="",
                error_type=self._error_type(record),
                error_stack=self._stack(record),
                event_type="log",
            )
            get_store().write(evt)
        except Exception:
            # 日志处理器绝不能抛异常（否则会递归进入
            # 日志系统并破坏调用方）；可观测性按约定
            # 只做尽力而为。
            pass

    def _error_type(self, record: logging.LogRecord) -> str | None:
        if record.exc_info and record.exc_info[0]:
            return record.exc_info[0].__name__
        return None

    def _stack(self, record: logging.LogRecord) -> str | None:
        if not record.exc_info:
            return None
        return "".join(traceback.format_exception(*record.exc_info))
