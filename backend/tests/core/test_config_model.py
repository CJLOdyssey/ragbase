"""core.config 的单元测试（LLMConfig 校验 + load_config 环境变量映射）。"""

from unittest.mock import patch

import pytest
from pydantic import ValidationError


class TestLLMConfig:
    def test_default_values(self):
        from core.config import LLMConfig

        cfg = LLMConfig()
        assert cfg.model == "deepseek-v4-flash"
        assert cfg.max_requirement_length == 2000

    def test_extra_fields_forbidden(self):
        from core.config import LLMConfig

        with pytest.raises(ValidationError):
            LLMConfig(unknown_field="nope")

    def test_model_min_length_validation(self):
        from core.config import LLMConfig

        with pytest.raises(ValidationError):
            LLMConfig(model="")

    def test_max_requirement_length_range(self):
        from core.config import LLMConfig

        with pytest.raises(ValidationError):
            LLMConfig(max_requirement_length=0)
        with pytest.raises(ValidationError):
            LLMConfig(max_requirement_length=20000)


class TestLoadConfig:
    def test_loads_from_env(self):
        from core.config import load_config

        env = {
            "OPENAI_MODEL": "gpt-4",
            "MAX_REQUIREMENT_LENGTH": "5000",
        }
        with patch("core.config.os.environ", env):
            cfg = load_config()
            assert cfg.model == "gpt-4"
            assert cfg.max_requirement_length == 5000

    def test_defaults_when_no_env(self):
        from core.config import load_config

        with patch("core.config.os.environ", {}):
            cfg = load_config()
            assert cfg.model == "deepseek-v4-flash"
            assert cfg.max_requirement_length == 2000


