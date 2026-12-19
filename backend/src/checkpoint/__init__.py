"""对话 checkpoint 工厂。

LangGraph checkpointer 负责在对话运行中保存与恢复状态；
本包只负责按配置创建和关闭 checkpointer。
"""

from checkpoint.factory import (
    close_checkpointer,
    create_checkpointer,
    create_checkpointer_async,
)

__all__ = [
    "close_checkpointer",
    "create_checkpointer",
    "create_checkpointer_async",
]
