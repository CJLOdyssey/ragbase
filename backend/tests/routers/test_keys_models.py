"""密钥模型/加密工具测试：请求校验、Fernet 加解密、掩码、ORM 默认值。"""

from unittest.mock import AsyncMock, patch

import pytest

pytestmark = pytest.mark.unit
from pydantic import ValidationError


class TestKeysModels:
    """测试 KeyCreateRequest/KeyUpdateRequest 校验及 Fernet 加密往返。"""

    def test_key_create_request_valid(self):
        from routers.keys import KeyCreateRequest

        req = KeyCreateRequest(
            provider="openai",
            label="My OpenAI Key",
            api_key="sk-test123",
        )
        assert req.provider == "openai"
        assert req.label == "My OpenAI Key"
        assert req.api_key == "sk-test123"
        assert req.capabilities == ["llm"]
        assert req.models == []
        assert req.is_default is False

    def test_key_create_request_without_label(self):
        from routers.keys import KeyCreateRequest

        req = KeyCreateRequest(provider="deepseek", api_key="sk-test")
        assert req.label is None

    def test_key_create_request_with_all_fields(self):
        from routers.keys import KeyCreateRequest

        req = KeyCreateRequest(
            provider="deepseek",
            capabilities=["llm", "embedding"],
            label="DeepSeek Key",
            api_key="sk-ds-test",
            base_url="https://api.deepseek.com",
            models=["deepseek-chat", "deepseek-coder"],
            is_default=True,
        )
        assert req.provider == "deepseek"
        assert req.capabilities == ["llm", "embedding"]
        assert req.base_url == "https://api.deepseek.com"
        assert len(req.models) == 2
        assert req.is_default is True

    def test_key_create_request_invalid_provider_pattern(self):
        from routers.keys import KeyCreateRequest

        with pytest.raises(ValidationError):
            KeyCreateRequest(
                provider="OpenAI!",
                label="test",
                api_key="sk-test",
            )

    def test_key_create_request_invalid_capability(self):
        from routers.keys import KeyCreateRequest

        with pytest.raises(ValidationError):
            KeyCreateRequest(
                provider="openai",
                capabilities=["bogus"],
                label="test",
                api_key="sk-test",
            )

    def test_key_create_request_empty_provider(self):
        from routers.keys import KeyCreateRequest

        with pytest.raises(ValidationError):
            KeyCreateRequest(
                provider="",
                label="test",
                api_key="sk-test",
            )

    def test_key_create_request_label_max_length(self):
        from routers.keys import KeyCreateRequest

        with pytest.raises(ValidationError):
            KeyCreateRequest(
                provider="openai",
                label="x" * 65,
                api_key="sk-test",
            )

    def test_key_update_request_partial(self):
        from routers.keys import KeyUpdateRequest

        req = KeyUpdateRequest(label="Updated Label")
        assert req.label == "Updated Label"
        assert req.api_key is None
        assert req.is_active is None

    def test_advanced_params_reject_out_of_range(self):
        """高级配置参数必须落在边界内，避免 0 并发/温度 2.1 落库。"""
        from routers.keys import KeyCreateRequest

        for params in (
            {"rpm": "0"},
            {"tpm": "0"},
            {"timeout": "0"},
            {"retry": "-1"},
            {"retry": "1.5"},
            {"temperature": "2.1"},
            {"max_tokens": "0"},
            {"speed": "0"},
        ):
            with pytest.raises(ValidationError):
                KeyCreateRequest(
                    provider="custom",
                    label="test",
                    api_key="sk-test",
                    advanced_config={"m": {"params": params}},
                )

    def test_advanced_params_accept_boundaries(self):
        from routers.keys import KeyCreateRequest

        req = KeyCreateRequest(
            provider="custom",
            label="test",
            api_key="sk-test",
            advanced_config={
                "m": {
                    "params": {
                        "rpm": "1",
                        "tpm": "100000000",
                        "timeout": "3600",
                        "retry": "0",
                        "temperature": "2",
                        "max_tokens": "1",
                    }
                }
            },
        )
        assert req.advanced_config["m"].params["temperature"] == "2"

    def test_key_update_request_invalid_capability(self):
        from routers.keys import KeyUpdateRequest

        with pytest.raises(ValidationError):
            KeyUpdateRequest(capabilities=["bad_type"])

    def test_key_create_request_with_model_types(self):
        from routers.keys import KeyCreateRequest

        req = KeyCreateRequest(
            provider="custom",
            label="SiliconFlow",
            api_key="sk-test",
            models=["gpt-4o"],
            model_types={"gpt-4o": "embedding"},
        )
        assert req.model_types == {"gpt-4o": "embedding"}

    def test_key_create_request_invalid_model_type_value(self):
        from routers.keys import KeyCreateRequest

        with pytest.raises(ValidationError):
            KeyCreateRequest(
                provider="custom",
                label="test",
                api_key="sk-test",
                model_types={"gpt-4o": "bogus"},
            )

    def test_key_update_request_model_types(self):
        from routers.keys import KeyUpdateRequest

        req = KeyUpdateRequest(model_types={"gpt-4o": "llm"})
        assert req.model_types == {"gpt-4o": "llm"}

    def test_key_update_request_invalid_model_type_value(self):
        from routers.keys import KeyUpdateRequest

        with pytest.raises(ValidationError):
            KeyUpdateRequest(model_types={"gpt-4o": "bogus"})

    def test_fetch_models_request(self):
        from routers.keys import FetchModelsRequest

        req = FetchModelsRequest(api_key="sk-test", base_url="https://api.test.com")
        assert req.api_key == "sk-test"
        assert req.base_url == "https://api.test.com"
        assert req.provider == "custom"

    def test_key_response_model_fields(self):
        from routers.keys import KeyResponse

        resp = KeyResponse(
            id="key-1",
            provider="openai",
            capabilities=["llm"],
            label="test",
            key_masked="sk-...est",
            base_url=None,
            models=["gpt-4"],
            is_active=True,
            is_default=False,
            last_used_at=None,
            created_at=None,
        )
        assert resp.key_masked == "sk-...est"
        assert resp.is_active is True
        assert resp.models == ["gpt-4"]

    def test_key_response_model_types_field(self):
        from routers.keys import KeyResponse

        resp = KeyResponse(
            id="key-1",
            provider="custom",
            capabilities=["llm"],
            label="test",
            key_masked="sk-...est",
            base_url=None,
            models=["gpt-4o"],
            model_types={"gpt-4o": "embedding"},
            is_active=True,
            is_default=False,
            last_used_at=None,
            created_at=None,
        )
        assert resp.model_types == {"gpt-4o": "embedding"}

    def test_advanced_config_schema(self):
        from routers.keys import KeyCreateRequest

        req = KeyCreateRequest(
            provider="custom",
            label="advanced",
            api_key="sk-test",
            models=["gpt-4o"],
            advanced_config={
                "gpt-4o": {
                    "caps": ["vision", "vision"],
                    "context": {"input": "256K", "output": "32K"},
                    "params": {"rpm": "120", "retry": "3"},
                }
            },
        )
        assert req.advanced_config is not None
        assert req.advanced_config["gpt-4o"].caps == ["vision", "vision"]
        assert req.advanced_config["gpt-4o"].context["input"] == "256K"

    def test_advanced_config_rejects_unknown_cap(self):
        from routers.keys import KeyCreateRequest

        with pytest.raises(ValidationError):
            KeyCreateRequest(
                provider="custom",
                label="advanced",
                api_key="sk-test",
                advanced_config={
                    "gpt-4o": {
                        "caps": ["unknown"],
                        "context": {"input": "128K", "output": "16K"},
                        "params": {},
                    }
                },
            )


# ── /api/keys HTTP 往返测试 ───────────────────────────────────────────────


def test_model_types_roundtrip_create_and_update(client):
    created = client.post(
        "/api/keys",
        json={
            "provider": "custom",
            "capabilities": ["llm"],
            "label": "roundtrip",
            "api_key": "sk-test",
            "models": ["gpt-4o"],
            "model_types": {"gpt-4o": "embedding"},
            "is_default": False,
        },
    )
    assert created.status_code == 201
    assert created.json()["model_types"] == {"gpt-4o": "embedding"}

    updated = client.put(
        f"/api/keys/{created.json()['id']}",
        json={"model_types": {"gpt-4o": "rerank"}},
    )
    assert updated.status_code == 200
    assert updated.json()["model_types"] == {"gpt-4o": "rerank"}


def test_add_key_rejects_unknown_model_type_value(client):
    resp = client.post(
        "/api/keys",
        json={
            "provider": "custom",
            "capabilities": ["llm"],
            "label": "bad",
            "api_key": "sk-test",
            "models": ["gpt-4o"],
            "model_types": {"gpt-4o": "bogus"},
            "is_default": False,
        },
    )
    assert resp.status_code == 422


def test_advanced_config_roundtrip_create_and_update(client):
    config = {
        "gpt-4o": {
            "caps": ["vision", "vision"],
            "context": {"input": "256K", "output": "32K"},
            "params": {"rpm": "120", "timeout": "45", "retry": "3"},
            "enabled": True,
        }
    }
    created = client.post(
        "/api/keys",
        json={
            "provider": "custom",
            "capabilities": ["embedding"],
            "label": "advanced-roundtrip",
            "api_key": "sk-test",
            "models": ["gpt-4o"],
            "model_types": {"gpt-4o": "embedding"},
            "advanced_config": config,
            "is_default": False,
        },
    )
    assert created.status_code == 201
    assert created.json()["advanced_config"] == config

    updated_config = {
        "gpt-4o": {
            "caps": ["reasoning"],
            "context": {"input": "64K", "output": "8K"},
            "params": {"rpm": "90"},
            "enabled": True,
        }
    }
    updated = client.put(
        f"/api/keys/{created.json()['id']}",
        json={"advanced_config": updated_config},
    )
    assert updated.status_code == 200
    assert updated.json()["advanced_config"] == updated_config

    listed = client.get("/api/keys")
    row = next(item for item in listed.json() if item["id"] == created.json()["id"])
    assert row["advanced_config"] == updated_config


def test_duplicate_provider_model_is_rejected(client):
    first = client.post(
        "/api/keys",
        json={
            "provider": "deepseek",
            "capabilities": ["llm"],
            "label": "first",
            "api_key": "sk-test-a",
            "models": ["deepseek-chat"],
        },
    )
    assert first.status_code == 201

    duplicate = client.post(
        "/api/keys",
        json={
            "provider": "deepseek",
            "capabilities": ["llm"],
            "label": "second",
            "api_key": "sk-test-b",
            "models": ["deepseek-chat"],
        },
    )
    assert duplicate.status_code == 409
    assert duplicate.json()["detail"]["error"]["code"] == "KEY_003"
    assert "deepseek-chat" in duplicate.json()["detail"]["error"]["message"]

    different_model = client.post(
        "/api/keys",
        json={
            "provider": "deepseek",
            "capabilities": ["llm"],
            "label": "reasoner",
            "api_key": "sk-test-c",
            "models": ["deepseek-reasoner"],
        },
    )
    assert different_model.status_code == 201

    different_provider = client.post(
        "/api/keys",
        json={
            "provider": "openai",
            "capabilities": ["llm"],
            "label": "openai-chat",
            "api_key": "sk-test-d",
            "models": ["deepseek-chat"],
        },
    )
    assert different_provider.status_code == 201


def test_update_key_allows_self_and_rejects_other_key_model(client):
    first = client.post(
        "/api/keys",
        json={
            "provider": "deepseek",
            "capabilities": ["llm"],
            "label": "first",
            "api_key": "sk-test-a",
            "models": ["deepseek-chat"],
        },
    )
    second = client.post(
        "/api/keys",
        json={
            "provider": "deepseek",
            "capabilities": ["llm"],
            "label": "second",
            "api_key": "sk-test-b",
            "models": ["deepseek-reasoner"],
        },
    )
    assert first.status_code == 201
    assert second.status_code == 201

    self_update = client.put(
        f"/api/keys/{first.json()['id']}",
        json={"models": ["deepseek-chat"]},
    )
    assert self_update.status_code == 200

    conflict = client.put(
        f"/api/keys/{second.json()['id']}",
        json={"models": ["deepseek-reasoner", "deepseek-chat"]},
    )
    assert conflict.status_code == 409
    assert conflict.json()["detail"]["error"]["code"] == "KEY_003"

    listed = client.get("/api/keys").json()
    second_row = next(item for item in listed if item["id"] == second.json()["id"])
    assert second_row["models"] == ["deepseek-reasoner"]


def test_create_key_does_not_fetch_or_overwrite_models(client):
    with patch(
        "routers.keys.test_api_key_connection",
        new=AsyncMock(return_value={"success": True, "models": ["a", "b"]}),
    ) as connection_mock:
        created = client.post(
            "/api/keys",
            json={
                "provider": "custom",
                "capabilities": ["llm"],
                "label": "selected-only",
                "api_key": "sk-test",
                "models": ["selected-model"],
            },
        )

    assert created.status_code == 201
    assert created.json()["models"] == ["selected-model"]
    connection_mock.assert_not_awaited()

    listed = client.get("/api/keys").json()
    assert listed[0]["models"] == ["selected-model"]


def test_encrypt_decrypt_roundtrip():
    from core.infra.key_vault import decrypt_api_key, encrypt_api_key

    with patch.dict("os.environ", {"KEY_VAULT_SECRET": "a" * 32}):
        plaintext = "sk-my-secret-api-key-12345"
        encrypted = encrypt_api_key(plaintext)
        assert encrypted != plaintext
        decrypted = decrypt_api_key(encrypted)
        assert decrypted == plaintext


def test_mask_api_key():
    from core.infra.key_vault import mask_api_key

    masked = mask_api_key("sk-my-secret-key-xyz")
    assert masked == "sk-...-xyz"


def test_mask_short_key():
    from core.infra.key_vault import mask_api_key

    masked = mask_api_key("abc")
    assert masked == "ab***"


def test_encrypt_empty_key_raises():
    from core.infra.key_vault import encrypt_api_key

    with pytest.raises(ValueError, match="must not be empty"):
        encrypt_api_key("")


def test_decrypt_empty_key_raises():
    from core.infra.key_vault import decrypt_api_key

    with pytest.raises(ValueError, match="must not be empty"):
        decrypt_api_key("")


def test_user_api_key_model_columns():
    from core.infra.database import UserApiKey

    cols = {c.name for c in UserApiKey.__table__.columns}
    assert "encrypted_key" in cols
    assert "provider" in cols
    assert "capabilities" in cols
    assert "is_default" in cols
    assert "is_active" in cols
    assert "advanced_config" in cols


def test_user_api_key_defaults():
    from core.infra.database import UserApiKey

    c_map = {c.name: c for c in UserApiKey.__table__.columns}
    caps_default = c_map["capabilities"].default.arg
    assert callable(caps_default) and caps_default(None) == []
    assert c_map["is_active"].default.arg is True
    assert c_map["is_default"].default.arg is False


# ─────────────────────────────────────────────────────────────────────
# 10. backend/streaming.py —— StreamEmitter 边界场景
# ─────────────────────────────────────────────────────────────────────


