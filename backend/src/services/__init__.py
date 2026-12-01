"""服务层 —— 供路由和任务使用的业务逻辑抽象。

业务代码直接从子模块导入（`from services.run_service import
run_service`）。本包的 `__init__` 有意不重新绑定实例名，
因此 `from services import run_service` 得到的仍是 run_service *模块*
（它暴露了测试和流水线使用的 `RUN_DISPATCH` 模块常量）。
"""

import services.run_service  # noqa: F401  (keeps the module importable via the package)
import services.session_service  # noqa: F401
from services.run_service import RunService
from services.session_service import with_requirement_message

__all__ = [
    "RunService",
    "with_requirement_message",
]
