"""backend/repository/keys_crud.py 的单元测试——直接测试 repo 函数。"""

import pytest


@pytest.mark.parametrize(
    "raw,expected",
    [
        (None, False),
        ("", False),
        ("0", False),
        ("no", False),
        ("1", True),
        ("true", True),
        ("YES", True),
        (" 1 ", True),
    ],
)
def test_shared_demo_enabled_values(monkeypatch, raw, expected):
    """共享演示开关只有一份判定实现，真值集合在此固定。"""
    from repository.keys_policy import shared_demo_enabled

    if raw is None:
        monkeypatch.delenv("ENABLE_SHARED_DEMO_KEYS", raising=False)
    else:
        monkeypatch.setenv("ENABLE_SHARED_DEMO_KEYS", raw)
    assert shared_demo_enabled() is expected


@pytest.mark.asyncio
async def test_create_api_key_default_clears_others(db_engine):
    from repository.keys_crud import create_api_key

    key1 = await create_api_key("user1", "openai", plaintext_key="sk-key-1", is_default=True)
    assert key1.is_default is True

    key2 = await create_api_key("user1", "deepseek", plaintext_key="sk-key-2", is_default=True)
    assert key2.is_default is True

    from core.infra.database import get_session_factory
    from orm import UserApiKey
    factory = get_session_factory()
    async with factory() as session:
        from sqlalchemy import select
        result = await session.execute(
            select(UserApiKey).where(UserApiKey.user_id == "user1", UserApiKey.is_default)
        )
        rows = result.scalars().all()
        assert len(rows) == 1
        assert rows[0].id == key2.id


@pytest.mark.asyncio
async def test_get_api_keys_with_fallback(db_engine, monkeypatch):
    from repository.keys_crud import create_api_key, get_api_keys

    await create_api_key("anonymous", "openai", plaintext_key="sk-anon-key-12345")

    monkeypatch.delenv("ENABLE_SHARED_DEMO_KEYS", raising=False)
    assert await get_api_keys("someuser") == []

    monkeypatch.setenv("ENABLE_SHARED_DEMO_KEYS", "1")
    keys = await get_api_keys("someuser")
    assert len(keys) > 0
    assert keys[0]["provider"] == "openai"
    assert "..." in keys[0]["key_masked"]

    keys_direct = await get_api_keys("anonymous")
    assert len(keys_direct) > 0
    assert keys_direct[0]["provider"] == "openai"

    monkeypatch.delenv("ENABLE_SHARED_DEMO_KEYS", raising=False)


@pytest.mark.asyncio
async def test_get_api_keys_no_fallback_for_anonymous(db_engine):
    from repository.keys_crud import get_api_keys

    keys = await get_api_keys("anonymous")
    assert keys == []


@pytest.mark.asyncio
async def test_get_api_keys_decrypt_failure_graceful(db_engine):
    from unittest.mock import patch

    from core.infra.database import get_session_factory
    from orm import UserApiKey
    from repository.keys_crud import get_api_keys

    factory = get_session_factory()
    async with factory() as session:
        obj = UserApiKey(
            id="bad-key-id-1234",
            user_id="user1",
            provider="openai",
            capabilities=["llm"],
            label="bad",
            encrypted_key="not-valid-fernet",
            models="",
            is_active=True,
        )
        session.add(obj)
        await session.commit()

    with patch("repository.keys_crud_core.logger") as mock_logger:
        keys = await get_api_keys("user1")

    assert len(keys) == 1
    assert "解密失败" in keys[0]["key_masked"]
    assert keys[0]["status"] == "decrypt_failed"
    assert keys[0]["decryption_error"] is True

    # 列表入口按用户汇总一条告警，不逐条刷日志。
    assert mock_logger.warning.call_count == 1
    assert mock_logger.warning.call_args.args[0].startswith("API key decryption failed")
    assert mock_logger.warning.call_args.args[1:] == ("user1", 1, "bad-key-id-1234")


@pytest.mark.asyncio
async def test_set_model_enabled_persists_without_touching_siblings(db_engine):
    from repository.keys_crud import create_api_key, get_api_key_for_use
    from repository.keys_crud_core import set_model_enabled

    key = await create_api_key(
        "user1",
        "openai",
        plaintext_key="sk-status-test",
        models=["gpt-4o", "gpt-4o-mini"],
        advanced_config={
            "gpt-4o": {
                "caps": ["vision"],
                "context": {"input": "128K", "output": "16K"},
                "params": {"rpm": "600"},
            },
        },
    )

    result = await set_model_enabled(key.id, "user1", "gpt-4o", False)

    assert result is not None
    assert result["enabled"] is False
    assert result["advanced_config"]["gpt-4o"]["enabled"] is False
    assert "gpt-4o-mini" not in result["advanced_config"]

    stored = await get_api_key_for_use(key.id, "user1")
    assert stored is not None
    assert stored["advanced_config"]["gpt-4o"]["enabled"] is False
    assert stored["advanced_config"]["gpt-4o"]["caps"] == ["vision"]


@pytest.mark.asyncio
async def test_set_model_enabled_rejects_unknown_model(db_engine):
    from repository.keys_crud import create_api_key
    from repository.keys_crud_core import set_model_enabled

    key = await create_api_key(
        "user1",
        "openai",
        plaintext_key="sk-status-test-2",
        models=["gpt-4o"],
    )

    assert await set_model_enabled(key.id, "user1", "missing", False) is None
    assert await set_model_enabled(key.id, "other-user", "gpt-4o", False) is None


@pytest.mark.asyncio
async def test_get_api_key_for_model_skips_disabled(db_engine):
    from repository.keys_crud import create_api_key, get_api_key_for_model

    await create_api_key(
        "user1",
        "openai",
        plaintext_key="sk-status-test-3",
        models=["gpt-4o"],
        advanced_config={"gpt-4o": {"enabled": False}},
    )

    assert await get_api_key_for_model("gpt-4o", "user1") is None


@pytest.mark.asyncio
async def test_get_api_key_for_use_found(db_engine):
    from repository.keys_crud import create_api_key, get_api_key_for_use

    k = await create_api_key("user1", "openai", plaintext_key="sk-real-key-xyz")
    result = await get_api_key_for_use(k.id, "user1")
    assert result is not None
    assert result["api_key"] == "sk-real-key-xyz"
    assert result["provider"] == "openai"


@pytest.mark.asyncio
async def test_get_api_key_for_use_not_found(db_engine):
    from repository.keys_crud import get_api_key_for_use

    result = await get_api_key_for_use("nonexistent", "user1")
    assert result is None


@pytest.mark.asyncio
async def test_get_api_key_for_use_decrypt_failure_returns_none(db_engine):
    from unittest.mock import patch

    from core.infra.database import get_session_factory
    from orm import UserApiKey
    from repository.keys_crud import get_api_key_for_use

    factory = get_session_factory()
    async with factory() as session:
        session.add(
            UserApiKey(
                id="bad-key-for-use",
                user_id="user1",
                provider="openai",
                capabilities=["llm"],
                label="bad",
                encrypted_key="not-valid-fernet",
                models="",
                is_active=True,
            )
        )
        await session.commit()

    with patch("repository.keys_crud_core.logger") as mock_logger:
        result = await get_api_key_for_use("bad-key-for-use", "user1")

    assert result is None
    assert mock_logger.warning.call_count == 1
    assert "decryption failed" in mock_logger.warning.call_args.args[0]


@pytest.mark.asyncio
async def test_get_api_key_for_use_anonymous_fallback(db_engine, monkeypatch):
    from repository.keys_crud import create_api_key, get_api_key_for_use

    monkeypatch.delenv("ENABLE_SHARED_DEMO_KEYS", raising=False)
    k = await create_api_key("anonymous", "openai", plaintext_key="sk-anon-key")
    assert await get_api_key_for_use(k.id, "someuser") is None

    monkeypatch.setenv("ENABLE_SHARED_DEMO_KEYS", "1")
    result = await get_api_key_for_use(k.id, "someuser")
    assert result is not None
    assert result["api_key"] == "sk-anon-key"


@pytest.mark.asyncio
async def test_get_api_key_for_use_inactive_returns_none(db_engine):
    from repository.keys_crud import create_api_key, get_api_key_for_use, update_api_key

    k = await create_api_key("user1", "openai", plaintext_key="sk-test")
    await update_api_key(k.id, "user1", is_active=False)
    result = await get_api_key_for_use(k.id, "user1")
    assert result is None


@pytest.mark.asyncio
async def test_update_api_key_partial(db_engine):
    from repository.keys_crud import create_api_key, update_api_key

    k = await create_api_key("user1", "openai", plaintext_key="sk-original", label="old")
    result = await update_api_key(k.id, "user1", label="new-label")
    assert result is not None
    assert result["label"] == "new-label"


@pytest.mark.asyncio
async def test_update_api_key_not_found(db_engine):
    from repository.keys_crud import update_api_key

    result = await update_api_key("nonexistent", "user1", label="test")
    assert result is None


@pytest.mark.asyncio
async def test_update_api_key_wrong_owner(db_engine):
    from repository.keys_crud import create_api_key, update_api_key

    k = await create_api_key("user1", "openai", plaintext_key="sk-test")
    result = await update_api_key(k.id, "otheruser", label="hacked")
    assert result is None


@pytest.mark.asyncio
async def test_update_api_key_anonymous_fallback_denied(db_engine):
    from repository.keys_crud import create_api_key, update_api_key

    k = await create_api_key("anonymous", "openai", plaintext_key="sk-anon")
    assert await update_api_key(k.id, "realuser", label="adopted") is None

    own_result = await update_api_key(k.id, "anonymous", label="owner-label")
    assert own_result is not None
    assert own_result["label"] == "owner-label"


@pytest.mark.asyncio
async def test_update_api_key_reencrypt(db_engine):
    from repository.keys_crud import create_api_key, update_api_key

    k = await create_api_key("user1", "openai", plaintext_key="sk-original")
    result = await update_api_key(k.id, "user1", plaintext_key="sk-new-value")
    assert result is not None


@pytest.mark.asyncio
async def test_update_api_key_default_clears_others(db_engine):
    from repository.keys_crud import create_api_key, update_api_key

    await create_api_key("user1", "openai", plaintext_key="sk-1", is_default=True)
    k2 = await create_api_key("user1", "deepseek", plaintext_key="sk-2")

    await update_api_key(k2.id, "user1", is_default=True)

    from core.infra.database import get_session_factory
    from orm import UserApiKey
    factory = get_session_factory()
    async with factory() as session:
        from sqlalchemy import select
        result = await session.execute(
            select(UserApiKey).where(UserApiKey.user_id == "user1", UserApiKey.is_default)
        )
        defaults = result.scalars().all()
        assert len(defaults) == 1
        assert defaults[0].id == k2.id


@pytest.mark.asyncio
async def test_delete_api_key(db_engine):
    from repository.keys_crud import create_api_key, delete_api_key

    k = await create_api_key("user1", "openai", plaintext_key="sk-del")
    assert await delete_api_key(k.id, "user1") is True
    assert await delete_api_key(k.id, "user1") is False


@pytest.mark.asyncio
async def test_delete_api_key_not_found(db_engine):
    from repository.keys_crud import delete_api_key

    assert await delete_api_key("nonexistent", "user1") is False


@pytest.mark.asyncio
async def test_delete_api_key_wrong_owner(db_engine):
    from repository.keys_crud import create_api_key, delete_api_key

    k = await create_api_key("user1", "openai", plaintext_key="sk-del")
    assert await delete_api_key(k.id, "otheruser") is False


@pytest.mark.asyncio
async def test_delete_api_key_anonymous_fallback_denied(db_engine):
    from repository.keys_crud import create_api_key, delete_api_key

    k = await create_api_key("anonymous", "openai", plaintext_key="sk-del")
    assert await delete_api_key(k.id, "realuser") is False
    assert await delete_api_key(k.id, "anonymous") is True


@pytest.mark.asyncio
async def test_get_default_api_key(db_engine):
    from repository.keys_crud import create_api_key, get_default_api_key

    await create_api_key("user1", "openai", plaintext_key="sk-def", is_default=True)
    result = await get_default_api_key("user1")
    assert result is not None
    assert result["api_key"] == "sk-def"


@pytest.mark.asyncio
async def test_get_default_api_key_fallback_anonymous(db_engine, monkeypatch):
    from repository.keys_crud import create_api_key, get_default_api_key

    monkeypatch.setenv("ENABLE_SHARED_DEMO_KEYS", "1")
    await create_api_key("anonymous", "openai", plaintext_key="sk-anon-def", is_default=True)
    result = await get_default_api_key("someuser")
    assert result is not None
    assert result["api_key"] == "sk-anon-def"


@pytest.mark.asyncio
async def test_get_default_api_key_none(db_engine):
    from repository.keys_crud import get_default_api_key

    result = await get_default_api_key("someuser")
    assert result is None


@pytest.mark.asyncio
async def test_get_default_api_key_returns_user_default(db_engine):
    from repository.keys_crud import create_api_key, get_default_api_key

    await create_api_key("u_default1", "openai", plaintext_key="sk-user-def", is_default=True)
    result = await get_default_api_key("u_default1")
    assert result is not None
    assert result["api_key"] == "sk-user-def"


@pytest.mark.asyncio
async def test_get_default_api_key_does_not_use_other_users_default(db_engine):
    from repository.keys_crud import create_api_key, get_default_api_key

    await create_api_key("otheruser", "openai", plaintext_key="sk-other", is_default=True)
    assert await get_default_api_key("u_no_key_xyz") is None


@pytest.mark.asyncio
async def test_get_embedding_api_key(db_engine):
    from repository.keys_crud import create_api_key, get_embedding_api_key

    await create_api_key("user1", "openai", capabilities=["embedding"], plaintext_key="sk-emb")
    result = await get_embedding_api_key("user1")
    assert result == "sk-emb"


@pytest.mark.asyncio
async def test_get_embedding_api_key_both(db_engine):
    from repository.keys_crud import create_api_key, get_embedding_api_key

    await create_api_key("user1", "openai", capabilities=["llm", "embedding"], plaintext_key="sk-both")
    result = await get_embedding_api_key("user1")
    assert result == "sk-both"


@pytest.mark.asyncio
async def test_get_embedding_api_key_none(db_engine):
    from repository.keys_crud import get_embedding_api_key

    result = await get_embedding_api_key("user1")
    assert result is None


@pytest.mark.asyncio
async def test_get_embedding_api_key_beyond_row_window(db_engine):
    """SQL 端过滤必须能找到旧 50 行窗口之外的匹配 key。"""
    from repository.keys_crud import create_api_key, get_embedding_api_key

    for i in range(60):
        await create_api_key("user1", "openai", plaintext_key=f"sk-llm-{i}")
    await create_api_key("user1", "openai", capabilities=["embedding"], plaintext_key="sk-emb-60")
    result = await get_embedding_api_key("user1")
    assert result == "sk-emb-60"


@pytest.mark.asyncio
async def test_get_embedding_config_prefers_embedding_model_key(db_engine):
    """models 列表中指定了 embedding 模型的 key 优先于更早的普通 key。"""
    from repository.keys_crud import create_api_key, get_embedding_config

    # 较旧的密钥：具备嵌入能力，但模型列表只有 LLM。
    await create_api_key(
        "user1", "custom", capabilities=["embedding"],
        plaintext_key="sk-deepseek", base_url="https://api.deepseek.com",
        models=["deepseek-v4-flash"],
    )
    # 较新的密钥：siliconflow，使用 bge-m3。
    await create_api_key(
        "user1", "custom", capabilities=["embedding"],
        plaintext_key="sk-silicon", base_url="https://api.siliconflow.cn/v1",
        models=["BAAI/bge-m3", "deepseek-ai/DeepSeek-V4"],
    )

    cfg = await get_embedding_config("user1")
    assert cfg is not None
    assert cfg["api_key"] == "sk-silicon"
    assert cfg["base_url"] == "https://api.siliconflow.cn/v1"
    assert cfg["model"] == "BAAI/bge-m3"


@pytest.mark.asyncio
async def test_get_embedding_config_preferred_disabled_refuses_fallback(db_engine):
    """KB 绑定的嵌入模型被禁用时不得换用其他模型（会跨向量空间）。"""
    from repository.keys_crud import create_api_key, get_embedding_config

    await create_api_key(
        "user1", "custom", capabilities=["embedding"],
        plaintext_key="sk-silicon", base_url="https://api.siliconflow.cn/v1",
        models=["BAAI/bge-m3"],
        advanced_config={"BAAI/bge-m3": {"enabled": False}},
    )
    await create_api_key(
        "user1", "custom", capabilities=["embedding"],
        plaintext_key="sk-other", base_url="https://other.example/v1",
        models=["other-embedding-v1"],
    )

    assert await get_embedding_config("user1", preferred_model="BAAI/bge-m3") is None


@pytest.mark.asyncio
async def test_get_embedding_config_falls_back_to_oldest(db_engine):
    """没有 embedding 命名的模型 → 最早的 key 胜出，保留其自身 endpoint 和环境变量模型。"""
    from rag.rag_embedding import EMBEDDING_MODEL
    from repository.keys_crud import create_api_key, get_embedding_config

    await create_api_key("user1", "dashscope", capabilities=["embedding"], plaintext_key="sk-old")
    await create_api_key("user1", "custom", capabilities=["embedding"], plaintext_key="sk-new")

    cfg = await get_embedding_config("user1")
    assert cfg == {"api_key": "sk-old", "base_url": None, "model": EMBEDDING_MODEL}


@pytest.mark.asyncio
async def test_get_embedding_config_is_scoped_to_requesting_user(db_engine):
    """A 的密钥不能被 B 解析到（改前 B 会拿到全库最早一把）。"""
    from repository.keys_crud import create_api_key, get_embedding_config

    await create_api_key(
        "user-a",
        "custom",
        capabilities=["embedding"],
        plaintext_key="sk-a",
        base_url="https://a.example/v1",
        models=["model-a-embedding"],
    )
    await create_api_key(
        "user-b",
        "custom",
        capabilities=["embedding"],
        plaintext_key="sk-b",
        base_url="https://b.example/v1",
        models=["model-b-embedding"],
    )

    cfg_a = await get_embedding_config("user-a")
    cfg_b = await get_embedding_config("user-b")

    assert cfg_a is not None and cfg_b is not None
    assert cfg_a["api_key"] == "sk-a"
    assert cfg_a["model"] == "model-a-embedding"
    assert cfg_b["api_key"] == "sk-b"
    assert cfg_b["model"] == "model-b-embedding"


@pytest.mark.asyncio
async def test_get_embedding_config_no_key_user_does_not_borrow(
    db_engine, monkeypatch
):
    """无嵌入密钥的用户不再借用他人密钥（共享演示默认关闭）。"""
    monkeypatch.delenv("ENABLE_SHARED_DEMO_KEYS", raising=False)
    from repository.keys_crud import create_api_key, get_embedding_config

    await create_api_key(
        "user-a", "custom", capabilities=["embedding"], plaintext_key="sk-a"
    )

    assert await get_embedding_config("user-c") is None


@pytest.mark.asyncio
async def test_get_embedding_config_empty_user_id_fails_closed(db_engine):
    """空 user_id 一律 fail-closed，绝不落到全库池。"""
    from repository.keys_crud import create_api_key, get_embedding_config

    await create_api_key(
        "user-a", "custom", capabilities=["embedding"], plaintext_key="sk-a"
    )

    assert await get_embedding_config("") is None


@pytest.mark.asyncio
async def test_get_embedding_config_shared_demo_fallback(db_engine, monkeypatch):
    """显式打开共享演示开关时，无密钥用户回落到 anonymous。"""
    monkeypatch.setenv("ENABLE_SHARED_DEMO_KEYS", "1")
    from repository.keys_crud import create_api_key, get_embedding_config

    await create_api_key(
        "anonymous",
        "custom",
        capabilities=["embedding"],
        plaintext_key="sk-anon",
        models=["BAAI/bge-m3"],
    )

    cfg = await get_embedding_config("user-c")

    assert cfg is not None
    assert cfg["api_key"] == "sk-anon"
    assert cfg["model"] == "BAAI/bge-m3"


@pytest.mark.asyncio
async def test_log_key_usage(db_engine):
    from repository.keys_crud import create_api_key, log_key_usage

    k = await create_api_key("user1", "openai", plaintext_key="sk-log")
    await log_key_usage(k.id, "user1", "run-1", "openai", "gpt-4", tokens_prompt=10, tokens_completion=20)

    from core.infra.database import get_session_factory
    from orm import KeyUsageLog
    factory = get_session_factory()
    async with factory() as session:
        from sqlalchemy import select
        result = await session.execute(select(KeyUsageLog))
        logs = result.scalars().all()
        assert len(logs) == 1
        assert logs[0].tokens_total == 30


@pytest.mark.asyncio
async def test_log_key_usage_with_error(db_engine):
    from repository.keys_crud import log_key_usage

    await log_key_usage(
        None, "user1", "run-2", "openai", "gpt-4",
        tokens_prompt=0, tokens_completion=0, status="error",
        error_message="timeout"
    )

    from core.infra.database import get_session_factory
    from orm import KeyUsageLog
    factory = get_session_factory()
    async with factory() as session:
        from sqlalchemy import select
        result = await session.execute(select(KeyUsageLog))
        log = result.scalar_one()
        assert log.status == "error"
        assert log.error_message == "timeout"


@pytest.mark.asyncio
async def test_update_api_key_base_url_and_models(db_engine):
    from repository.keys_crud import create_api_key, update_api_key

    k = await create_api_key("user1", "openai", plaintext_key="sk-test", base_url="http://old")
    result = await update_api_key(
        k.id, "user1",
        base_url="http://new",
        models=["gpt-4", "gpt-3.5-turbo"],
        capabilities=["embedding"],
    )
    assert result is not None
    assert result["capabilities"] == ["embedding"]


@pytest.mark.asyncio
async def test_update_api_key_set_inactive(db_engine):
    from repository.keys_crud import create_api_key, update_api_key

    k = await create_api_key("user1", "openai", plaintext_key="sk-active")
    result = await update_api_key(k.id, "user1", is_active=False)
    assert result is not None
    assert result["is_active"] is False


@pytest.mark.asyncio
async def test_get_api_keys_with_models(db_engine):
    from repository.keys_crud import create_api_key, get_api_keys

    await create_api_key(
        "user1", "openai", plaintext_key="sk-models",
        models=["gpt-4", "gpt-3.5-turbo"],
    )
    keys = await get_api_keys("user1")
    assert len(keys) == 1
    assert keys[0]["models"] == ["gpt-4", "gpt-3.5-turbo"]


@pytest.mark.asyncio
async def test_create_api_key_with_model_types_serialized(db_engine):
    from repository.keys_crud import create_api_key, get_api_keys

    await create_api_key(
        "user1", "custom", plaintext_key="sk-mt",
        models=["gpt-4o"], model_types={"gpt-4o": "embedding"},
    )
    keys = await get_api_keys("user1")
    assert len(keys) == 1
    assert keys[0]["model_types"] == {"gpt-4o": "embedding"}


@pytest.mark.asyncio
async def test_get_api_keys_model_types_none_by_default(db_engine):
    from repository.keys_crud import create_api_key, get_api_keys

    await create_api_key("user1", "custom", plaintext_key="sk-nomt", models=["gpt-4o"])
    keys = await get_api_keys("user1")
    assert len(keys) == 1
    assert keys[0]["model_types"] is None


@pytest.mark.asyncio
async def test_update_api_key_model_types_replace(db_engine):
    from repository.keys_crud import create_api_key, get_api_keys, update_api_key

    k = await create_api_key(
        "user1", "custom", plaintext_key="sk-upd", models=["gpt-4o"],
        model_types={"gpt-4o": "embedding"},
    )
    result = await update_api_key(k.id, "user1", model_types={"gpt-4o": "rerank"})
    assert result is not None
    assert result["model_types"] == {"gpt-4o": "rerank"}

    keys = await get_api_keys("user1")
    assert keys[0]["model_types"] == {"gpt-4o": "rerank"}


@pytest.mark.asyncio
async def test_update_api_key_model_types_clear(db_engine):
    from repository.keys_crud import create_api_key, update_api_key

    k = await create_api_key(
        "user1", "custom", plaintext_key="sk-clr", models=["gpt-4o"],
        model_types={"gpt-4o": "embedding"},
    )
    result = await update_api_key(k.id, "user1", model_types={})
    assert result is not None
    assert result["model_types"] == {}


@pytest.mark.asyncio
async def test_get_api_keys_empty_models(db_engine):
    from repository.keys_crud import create_api_key, get_api_keys

    await create_api_key("user1", "openai", plaintext_key="sk-no-models")
    keys = await get_api_keys("user1")
    assert len(keys) == 1
    assert keys[0]["models"] == []


@pytest.mark.asyncio
async def test_get_api_key_for_use_models_list(db_engine):
    from repository.keys_crud import create_api_key, get_api_key_for_use

    k = await create_api_key(
        "user1", "openai", plaintext_key="sk-models",
        models=["gpt-4", "o1-preview"],
    )
    result = await get_api_key_for_use(k.id, "user1")
    assert result is not None
    assert "gpt-4" in result["models"]


@pytest.mark.asyncio
async def test_get_api_keys_with_last_used_at(db_engine):
    from datetime import UTC, datetime

    from core.infra.database import get_session_factory
    from orm import UserApiKey
    from repository.keys_crud import create_api_key, get_api_keys

    k = await create_api_key("user1", "openai", plaintext_key="sk-lastused")
    factory = get_session_factory()
    async with factory() as session:
        obj = await session.get(UserApiKey, k.id)
        obj.last_used_at = datetime.now(UTC)
        await session.commit()

    keys = await get_api_keys("user1")
    assert len(keys) == 1
    assert keys[0]["last_used_at"] is not None


@pytest.mark.asyncio
async def test_get_default_api_key_without_keys_returns_none(db_engine):
    """用户无 key、无匿名 key 时返回 None。"""
    from repository.keys_crud import get_default_api_key

    result = await get_default_api_key("regular_user_123")
    assert result is None


@pytest.mark.asyncio
async def test_get_default_api_key_anonymous_user_no_keys(db_engine):
    """匿名用户无 key 时返回 None。"""
    from repository.keys_crud import get_default_api_key

    result = await get_default_api_key("anonymous")
    assert result is None


@pytest.mark.asyncio
async def test_get_api_key_for_model_matches_models_list(db_engine):
    """models 列表包含所请求模型的 key 会被返回。"""
    from repository.keys_crud import create_api_key, get_api_key_for_model

    await create_api_key("user1", "custom", plaintext_key="sk-deepseek", base_url="https://api.deepseek.com", models=["deepseek-v4-flash"], is_default=False)
    sf = await create_api_key("user1", "custom", plaintext_key="sk-siliconflow", base_url="https://api.siliconflow.cn/v1", models=["Qwen/Qwen3-8B", "deepseek-ai/DeepSeek-V4-Flash"], is_default=False)

    result = await get_api_key_for_model("Qwen/Qwen3-8B", "user1")
    assert result is not None
    assert result["id"] == sf.id
    assert result["base_url"] == "https://api.siliconflow.cn/v1"


@pytest.mark.asyncio
async def test_get_api_key_for_model_substring_does_not_match(db_engine):
    """模型查找必须匹配完整的逗号分隔项，而非子串。"""
    from repository.keys_crud import create_api_key, get_api_key_for_model

    await create_api_key("user1", "custom", plaintext_key="sk-deepseek", base_url="https://api.deepseek.com", models=["deepseek-v4-flash"], is_default=False)

    # 若按子串匹配，"deepseek-v4-flash" 会错误命中 "deepseek-v4-flash-x"
    assert await get_api_key_for_model("deepseek-v4-flash-x", "user1") is None
    assert await get_api_key_for_model("unknown-model", "user1") is None


@pytest.mark.asyncio
async def test_get_api_key_for_model_anonymous_fallback(db_engine):
    """非访客用户没有自己的密钥时回退到 anonymous 密钥。"""
    from repository.keys_crud import create_api_key, get_api_key_for_model

    await create_api_key("anonymous", "custom", plaintext_key="sk-anon-sf", base_url="https://api.siliconflow.cn/v1", models=["Qwen/Qwen3-8B"], is_default=False)

    result = await get_api_key_for_model("Qwen/Qwen3-8B", "some_user_123")
    assert result is not None
    assert result["base_url"] == "https://api.siliconflow.cn/v1"


@pytest.mark.asyncio
async def test_get_llm_config_uses_llm_capability_key(db_engine):
    """llm 端点解析只取声明 llm 能力的密钥，且按用户隔离。"""
    from repository.keys import get_llm_config
    from repository.keys_crud import create_api_key

    await create_api_key(
        "user-llm",
        "custom",
        capabilities=["embedding"],
        plaintext_key="sk-embedding-only",
        base_url="https://embed.example/v1",
        models=["bge-m3"],
    )
    await create_api_key(
        "user-llm",
        "custom",
        capabilities=["llm"],
        plaintext_key="sk-chat",
        base_url="https://chat.example/v1",
        models=["chat-model"],
    )
    await create_api_key(
        "user-other",
        "custom",
        capabilities=["llm"],
        plaintext_key="sk-other",
        models=["other-model"],
    )

    cfg = await get_llm_config("user-llm")
    assert cfg is not None
    assert cfg["api_key"] == "sk-chat"
    assert cfg["model"] == "chat-model"
    assert cfg["base_url"] == "https://chat.example/v1"

    other = await get_llm_config("user-other")
    assert other is not None and other["api_key"] == "sk-other"
    assert await get_llm_config("user-without-key") is None


def test_mask_api_key_status_never_leaks_plaintext():
    """掩码结果不得包含原始密钥，解密失败必须显式标记。"""
    from core.infra.key_vault import encrypt_api_key
    from repository.keys_crud_core import mask_api_key_status

    secret = "sk-this-is-a-sensitive-plaintext-key"
    masked, failed = mask_api_key_status(encrypt_api_key(secret))
    assert failed is False
    assert secret not in masked
    assert len(masked) < len(secret) and "..." in masked

    broken_mask, broken_failed = mask_api_key_status("definitely-not-a-valid-ciphertext")
    assert broken_failed is True
    assert "解密失败" in broken_mask


@pytest.mark.asyncio
async def test_get_key_usage_daily_groups_days_and_filters(db_engine):
    """按日聚合只统计成功调用，并支持 key/model 维度过滤。"""
    from datetime import UTC, date, datetime

    from core.infra.database import get_session_factory
    from orm import KeyUsageLog
    from repository.keys_crud import (
        create_api_key,
        get_key_usage_daily,
    )

    key_a = await create_api_key("usage-user", "openai", plaintext_key="sk-usage-a")
    key_b = await create_api_key("usage-user", "deepseek", plaintext_key="sk-usage-b")

    factory = get_session_factory()
    async with factory() as session:
        session.add_all(
            [
                KeyUsageLog(
                    key_id=key_a.id,
                    user_id="usage-user",
                    provider="openai",
                    model="gpt-4",
                    tokens_total=100,
                    status="success",
                    created_at=datetime(2026, 1, 1, 10, tzinfo=UTC),
                ),
                KeyUsageLog(
                    key_id=key_a.id,
                    user_id="usage-user",
                    provider="openai",
                    model="gpt-4",
                    tokens_total=50,
                    status="success",
                    created_at=datetime(2026, 1, 1, 11, tzinfo=UTC),
                ),
                KeyUsageLog(
                    key_id=key_b.id,
                    user_id="usage-user",
                    provider="deepseek",
                    model="deepseek-chat",
                    tokens_total=70,
                    status="success",
                    created_at=datetime(2026, 1, 2, 9, tzinfo=UTC),
                ),
                KeyUsageLog(
                    key_id=key_b.id,
                    user_id="usage-user",
                    provider="deepseek",
                    model="deepseek-chat",
                    tokens_total=999,
                    status="error",
                    created_at=datetime(2026, 1, 2, 10, tzinfo=UTC),
                ),
                KeyUsageLog(
                    key_id=key_a.id,
                    user_id="other-user",
                    provider="openai",
                    model="gpt-4",
                    tokens_total=888,
                    status="success",
                    created_at=datetime(2026, 1, 1, 12, tzinfo=UTC),
                ),
            ]
        )
        await session.commit()

    result = await get_key_usage_daily(
        "usage-user", from_date=date(2026, 1, 1), to_date=date(2026, 1, 3)
    )
    assert result["total_requests"] == 3
    assert result["total_tokens"] == 220
    assert result["days"] == [
        {"date": "2026-01-01", "requests": 2, "tokens": 150},
        {"date": "2026-01-02", "requests": 1, "tokens": 70},
    ]

    by_key = await get_key_usage_daily(
        "usage-user", from_date=date(2026, 1, 1), to_date=date(2026, 1, 3), key_id=key_b.id
    )
    assert by_key["total_requests"] == 1
    assert by_key["days"][0]["date"] == "2026-01-02"

    by_model = await get_key_usage_daily(
        "usage-user", from_date=date(2026, 1, 1), to_date=date(2026, 1, 3), model="gpt-4"
    )
    assert by_model["total_requests"] == 2
    assert by_model["total_tokens"] == 150
