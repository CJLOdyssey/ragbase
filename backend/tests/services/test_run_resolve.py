import pytest


@pytest.mark.asyncio
async def test_explicit_unavailable_key_does_not_fallback(monkeypatch):
    from services import run_resolve

    async def unavailable(*args, **kwargs):
        return None

    async def should_not_call(*args, **kwargs):
        raise AssertionError("explicit key failure must not fall back")

    monkeypatch.setattr(run_resolve, "get_api_key_for_use", unavailable)
    monkeypatch.setattr(run_resolve, "get_api_key_for_model", should_not_call)
    monkeypatch.setattr(run_resolve, "get_default_api_key", should_not_call)

    with pytest.raises(ValueError, match="重新"):
        await run_resolve.resolve_credentials("user1", "model-x", key_id="key-1")


@pytest.mark.asyncio
async def test_explicit_key_rejects_disabled_model(monkeypatch):
    from services import run_resolve

    async def disabled_entry(*args, **kwargs):
        return {
            "api_key": "sk-test",
            "base_url": "https://api.example.com",
            "model_types": {"model-x": "chat"},
            "advanced_config": {"model-x": {"enabled": False}},
        }

    monkeypatch.setattr(run_resolve, "get_api_key_for_use", disabled_entry)

    with pytest.raises(ValueError, match="已被禁用"):
        await run_resolve.resolve_credentials("user1", "model-x", key_id="key-1")


@pytest.mark.asyncio
async def test_default_key_rejects_disabled_model(monkeypatch):
    from services import run_resolve

    async def no_model_match(*args, **kwargs):
        return None

    async def disabled_default(*args, **kwargs):
        return {
            "api_key": "sk-test",
            "base_url": "https://api.example.com",
            "advanced_config": {"model-x": {"enabled": False}},
        }

    monkeypatch.setattr(run_resolve, "get_api_key_for_model", no_model_match)
    monkeypatch.setattr(run_resolve, "get_default_api_key", disabled_default)

    with pytest.raises(ValueError, match="已被禁用"):
        await run_resolve.resolve_credentials("user1", "model-x")


@pytest.mark.asyncio
async def test_default_key_without_model_is_rejected(monkeypatch):
    """默认 Key 的 models 不含目标模型时必须报错，不能静默借用别的供应商。"""
    from services import run_resolve

    async def no_model_match(*args, **kwargs):
        return None

    async def other_provider_default(*args, **kwargs):
        return {
            "api_key": "sk-sf",
            "base_url": "https://api.siliconflow.cn/v1",
            "models": ["Qwen/Qwen2.5-72B-Instruct", "BAAI/bge-m3"],
            "model_types": {"Qwen/Qwen2.5-72B-Instruct": "llm"},
        }

    monkeypatch.setattr(run_resolve, "get_api_key_for_model", no_model_match)
    monkeypatch.setattr(run_resolve, "get_default_api_key", other_provider_default)

    with pytest.raises(ValueError, match="没有可用的 API Key"):
        await run_resolve.resolve_credentials("user1", "deepseek-flash")


@pytest.mark.asyncio
async def test_default_key_with_model_resolves(monkeypatch):
    from services import run_resolve

    async def no_model_match(*args, **kwargs):
        return None

    async def matching_default(*args, **kwargs):
        return {
            "api_key": "sk-ds",
            "base_url": "https://api.deepseek.com",
            "models": ["deepseek-flash"],
            "advanced_config": {"deepseek-flash": {"enabled": True}},
        }

    monkeypatch.setattr(run_resolve, "get_api_key_for_model", no_model_match)
    monkeypatch.setattr(run_resolve, "get_default_api_key", matching_default)

    api_key, api_base, _ = await run_resolve.resolve_credentials(
        "user1", "deepseek-flash"
    )
    assert api_key == "sk-ds"
    assert api_base == "https://api.deepseek.com"


@pytest.mark.asyncio
async def test_model_settings_carry_params_and_context(monkeypatch):
    from services import run_resolve

    async def no_model_match(*args, **kwargs):
        return None

    async def matching_default(*args, **kwargs):
        return {
            "api_key": "sk-m",
            "base_url": "https://api.example.com",
            "models": ["model-m"],
            "advanced_config": {
                "model-m": {
                    "enabled": True,
                    "caps": ["vision", "vision"],
                    "context": {"input": "128K", "output": "16K"},
                    "params": {"temperature": "0.2", "rpm": "10"},
                }
            },
        }

    monkeypatch.setattr(run_resolve, "get_api_key_for_model", no_model_match)
    monkeypatch.setattr(run_resolve, "get_default_api_key", matching_default)

    _, _, settings = await run_resolve.resolve_credentials("user1", "model-m")
    assert settings["params"]["temperature"] == "0.2"
    assert settings["params"]["max_tokens"] == "16384"
    assert settings["context"] == {"input": "128K", "output": "16K"}
    assert settings["caps"] == ["vision", "vision"]
