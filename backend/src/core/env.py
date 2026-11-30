"""环境引导 —— .env 加载与安全的类型化读取。

由 config/app/database 共用，使 env 文件的解析语义集中在一处。
"""

from __future__ import annotations

import os
from pathlib import Path

# backend/.env — the backend package's project root.
_DEFAULT_ENV_FILE = Path(__file__).resolve().parents[2] / ".env"


def load_dotenv(path: Path | None = None) -> None:
    """将 ``.env`` 载入 os.environ，但不覆盖已有变量。

    标准 dotenv 语义：由 shell（或测试 fixture）已设置的变量
    优先于文件中的值。
    """
    env_file = path or _DEFAULT_ENV_FILE
    if not env_file.exists():
        return
    for line in env_file.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        key = key.strip()
        if key:
            os.environ.setdefault(key, _unquote(value.strip()))


def env_int(key: str, default: int) -> int:
    """读取整型环境变量，任何解析错误都回退到 ``default``。"""
    try:
        return int(os.environ[key])
    except (KeyError, ValueError, TypeError):
        return default


def env_float(key: str, default: float) -> float:
    """读取浮点环境变量，任何解析错误都回退到 ``default``。"""
    try:
        return float(os.environ[key])
    except (KeyError, ValueError, TypeError):
        return default


def _unquote(value: str) -> str:
    """去掉一对匹配的包裹引号，例如 'abc' 或 "abc"。"""
    if len(value) >= 2 and value[0] == value[-1] and value[0] in {'"', "'"}:
        return value[1:-1]
    return value


__all__ = ["env_float", "env_int", "load_dotenv"]
