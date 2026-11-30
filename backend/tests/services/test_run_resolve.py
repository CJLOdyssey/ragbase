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
