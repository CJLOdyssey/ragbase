"""LLM 配置 —— 环境变量驱动、Pydantic 校验、默认 BYOK。"""

import os

from pydantic import BaseModel, Field

from core.env import env_int, load_dotenv
from core.infra.logging_config import get_logger

logger = get_logger(__name__)

load_dotenv()


class LLMConfig(BaseModel):
    """带 Pydantic 校验的 LLM 运行时设置（强制边界）。"""

    # Reject unknown keys so a mapping typo fails loudly instead of silently
    # being ignored downstream.
    model_config = {"extra": "forbid"}

    model: str = Field(default="deepseek-v4-flash", min_length=1)
    max_requirement_length: int = Field(default=2000, ge=1, le=10000)


def load_config() -> LLMConfig:
    """从环境变量加载配置。"""
    model = os.environ.get("OPENAI_MODEL", "deepseek-v4-flash")
    max_requirement_length = env_int("MAX_REQUIREMENT_LENGTH", 2000)
    return LLMConfig(
        model=model,
        max_requirement_length=max_requirement_length,
    )
