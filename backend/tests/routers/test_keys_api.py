"""Keys API 路由测试 — capabilities 多值契约。"""


def test_add_key_rejects_unknown_capability(client):
    resp = client.post(
        "/api/keys",
        json={
            "provider": "openai",
            "capabilities": ["llm", "general"],
            "label": "bad",
            "api_key": "sk-test",
            "models": [],
            "is_default": False,
        },
    )
    assert resp.status_code == 422


def test_key_list_returns_model_types(client):
    created = client.post(
        "/api/keys",
        json={
            "provider": "custom",
            "capabilities": ["llm"],
            "label": "types",
            "api_key": "sk-test",
            "models": ["gpt-4o"],
            "model_types": {"gpt-4o": "embedding"},
            "is_default": False,
        },
    )
    assert created.status_code == 201

    resp = client.get("/api/keys")
    assert resp.status_code == 200
    row = next(k for k in resp.json() if k["label"] == "types")
    assert row["model_types"] == {"gpt-4o": "embedding"}
    assert row["status"] == "ok"
    assert row["decryption_error"] is False


def _key_payload(provider: str, **overrides):
    payload = {
        "provider": provider,
        "capabilities": ["llm"],
        "api_key": "sk-test-key",
        "models": ["gpt-4o"],
        "is_default": False,
    }
    payload.update(overrides)
    return payload


def test_add_key_without_label_derives_provider_name(client):
    resp = client.post("/api/keys", json=_key_payload("siliconflow"))
    assert resp.status_code == 201
    assert resp.json()["label"] == "硅基流动"


def test_add_key_duplicate_derived_name_gets_suffix(client):
    first = client.post("/api/keys", json=_key_payload("siliconflow"))
    second = client.post(
        "/api/keys",
        json=_key_payload("siliconflow", models=["deepseek-chat"]),
    )
    assert first.status_code == 201
    assert second.status_code == 201
    assert first.json()["label"] == "硅基流动"
    assert second.json()["label"] == "硅基流动-2"


def test_edit_key_without_label_keeps_existing_name(client):
    created = client.post(
        "/api/keys", json=_key_payload("openai", label="我的主力密钥")
    )
    assert created.status_code == 201
    key_id = created.json()["id"]

    resp = client.put(
        f"/api/keys/{key_id}", json={"base_url": "https://example.com/v1"}
    )
    assert resp.status_code == 200
    assert resp.json()["label"] == "我的主力密钥"


def test_rename_key_updates_only_the_display_name(client):
    created = client.post("/api/keys", json=_key_payload("openai", label="原名称"))
    key_id = created.json()["id"]

    resp = client.put(f"/api/keys/{key_id}", json={"label": "新名称"})
    assert resp.status_code == 200
    assert resp.json()["label"] == "新名称"

    row = next(k for k in client.get("/api/keys").json() if k["id"] == key_id)
    assert row["label"] == "新名称"
    assert row["models"] == ["gpt-4o"]
