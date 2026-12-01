"""轻量级异步事件总线，用于应用层面的解耦。

Usage
-----
    from core.infra.events import bus, Events

    async def on_run_created(run_id: str, **kw):
        notify(run_id)

    bus.on(Events.RUN_CREATED, on_run_created)

    # elsewhere …
    await bus.emit(Events.RUN_CREATED, run_id="abc-123")
"""

import asyncio
import logging
from collections import defaultdict
from collections.abc import Callable
from typing import Any

logger = logging.getLogger(__name__)

EventHandler = Callable[..., Any]


class EventBus:
    """简单的发布/订阅事件总线，用于解耦应用模块。"""

    def __init__(self) -> None:
        """初始化事件总线。"""
        self._handlers: dict[str, list[EventHandler]] = defaultdict(list)

    def on(self, event: str, handler: EventHandler) -> EventHandler:
        """为某个事件订阅处理函数。可用作装饰器。"""
        self._handlers[event].append(handler)
        return handler

    def off(self, event: str, handler: EventHandler) -> None:
        """取消某个事件上的处理函数订阅。"""
        self._handlers[event] = [h for h in self._handlers[event] if h is not handler]
        if not self._handlers[event]:
            del self._handlers[event]

    async def emit(self, event: str, **data: Any) -> None:
        """发射事件，以 ``**data`` 调用所有已注册的处理函数。"""
        for handler in self._handlers.get(event, []):
            try:
                # Call first, then await if needed — this also covers handlers
                # wrapped in functools.partial, which iscoroutinefunction misses.
                result = handler(**data)
                if asyncio.iscoroutine(result):
                    await result
            except Exception:
                name = getattr(handler, "__name__", repr(handler))
                logger.exception("Event handler %r failed for %s", name, event)

    def clear(self) -> None:
        """移除所有处理函数（在测试中很有用）。"""
        self._handlers.clear()


bus = EventBus()


class Events:
    """应用中统一使用的规范事件名称。"""

    RUN_CREATED = "run:created"
    AGENT_CONFIG_CHANGED = "agent_config:changed"
    KEY_CREATED = "key:created"
    KEY_DELETED = "key:deleted"
