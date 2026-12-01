"""LLM 配置 —— 环境变量驱动、Pydantic 校验、默认 BYOK。"""

import os

from pydantic import BaseModel, Field

from core.env import env_float, env_int, load_dotenv
from core.infra.logging_config import get_logger

logger = get_logger(__name__)

load_dotenv()


class LLMConfig(BaseModel):
    """带 Pydantic 校验的 LLM 运行时设置（强制边界）。"""

    # Reject unknown keys so a mapping typo fails loudly instead of silently
    # being ignored downstream.
    model_config = {"extra": "forbid"}

    api_key: str = Field(default="", repr=False)
    api_base: str | None = Field(default=None)
    model: str = Field(default="deepseek-v4-flash", min_length=1)
    temperature: float = Field(default=0.7, ge=0.0, le=1.0)
    max_rounds: int = Field(default=5, ge=1)
    timeout: int = Field(default=120, ge=10)
    max_retries: int = Field(default=3, ge=0)
    max_requirement_length: int = Field(default=2000, ge=1, le=10000)

    def __repr__(self) -> str:
        """对 API key 打码的安全字符串表示。"""
        safe = self.model_dump()
        safe["api_key"] = "***" if self.api_key else "(unset)"
        return f"LLMConfig({safe})"


def load_config() -> LLMConfig:
    """从环境变量加载配置。

    读取 DEEPSEEK_API_KEY/OPENAI_API_KEY 仅为向后兼容 ——
    服务端绝不会将其用作回退（BYOK 模式）。用户应通过前端
    密钥保险库配置自己的密钥。
    """
    api_key = os.environ.get("DEEPSEEK_API_KEY") or os.environ.get("OPENAI_API_KEY", "")
    api_base = os.environ.get("OPENAI_BASE_URL") or None
    model = os.environ.get("OPENAI_MODEL", "deepseek-v4-flash")
    temperature = env_float("TEMPERATURE", 0.7)
    max_rounds = env_int("MAX_ROUNDS", 5)
    timeout = env_int("TIMEOUT", 120)
    max_retries = env_int("MAX_RETRIES", 3)
    max_requirement_length = env_int("MAX_REQUIREMENT_LENGTH", 2000)
    return LLMConfig(
        api_key=api_key,
        api_base=api_base,
        model=model,
        temperature=temperature,
        max_rounds=max_rounds,
        timeout=timeout,
        max_retries=max_retries,
        max_requirement_length=max_requirement_length,
    )
