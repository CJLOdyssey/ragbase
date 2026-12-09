"""密钥域的共享策略开关。

集中放置会影响多个模块的同一策略，避免同一个环境变量在两处各写一遍判定逻辑。
"""

import os
from typing import Any


def is_model_enabled(
    advanced_config: dict[str, Any] | None,
    model: str,
) -> bool:
    """模型未显式标记为 disabled 时视为启用（兼容存量数据）。"""
    entry = (advanced_config or {}).get(model)
    return not (isinstance(entry, dict) and entry.get("enabled") is False)


def shared_demo_enabled() -> bool:
    """是否允许无密钥用户回落到 anonymous 共享演示密钥。

    默认关闭。只有显式把 ENABLE_SHARED_DEMO_KEYS 设为 1 / true / yes 时才开启；
    开启后的回落只读，不会让用户写入共享密钥。
    """
    return os.environ.get("ENABLE_SHARED_DEMO_KEYS", "").strip().lower() in {
        "1",
        "true",
        "yes",
    }
