"""Core —— 共享基础设施、配置、模型和错误处理。

为方便使用，精选再导出最常用的公共符号。调用方可以从这里导入，
也可以直接从定义模块导入
（例如 ``from core import get_logger`` 或 ``from core.infra.logging_config import get_logger``）。

``log_audit`` 和 ``seed_default_roles_and_admin`` 采用惰性解析
（PEP 562）：它们的定义模块在分层上位于本包之上
（audit → repository，seed → orm），若急切导入会使
``import orm`` 重入尚未初始化完成的 ``core``，从而抛出
ImportError。
"""

from typing import Any

from ._interfaces import StreamResponseHandler
from .base import Base
from .config import LLMConfig, load_config
from .error_codes import ErrorCode, error_response
from .infra.events import EventBus, Events
from .infra.key_vault import (
    decrypt_api_key,
    encrypt_api_key,
)
from .infra.logging_config import get_logger
from .infra.metrics import metrics_endpoint
from .infra.request_logger import RequestLogMiddleware

__all__ = [
    "Base",
    "ErrorCode",
    "EventBus",
    "Events",
    "RequestLogMiddleware",
    "StreamResponseHandler",
    "LLMConfig",
    "decrypt_api_key",
    "encrypt_api_key",
    "error_response",
    "get_logger",
    "load_config",
    "log_audit",
    "metrics_endpoint",
    "seed_default_roles_and_admin",
]

_LAZY_IMPORTS: dict[str, tuple[str, str]] = {
    "log_audit": ("core.audit", "log_audit"),
    "seed_default_roles_and_admin": ("core.seed", "seed_default_roles_and_admin"),
}


def __getattr__(name: str) -> Any:
    if name not in _LAZY_IMPORTS:
        raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
    from importlib import import_module

    module_path, symbol = _LAZY_IMPORTS[name]
    return getattr(import_module(module_path), symbol)


def __dir__() -> list[str]:
    return sorted(set(globals()) | set(__all__))
