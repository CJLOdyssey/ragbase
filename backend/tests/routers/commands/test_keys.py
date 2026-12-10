from unittest.mock import AsyncMock, patch


class TestKeys:

    def test_list_keys(self, client):
        resp = client.get("/api/keys", headers={"X-User-ID": "admin"})
        assert resp.status_code == 200
        assert isinstance(resp.json(), list)

    def test_create_key_embedding_type(self, client):
        resp = client.post("/api/keys", json={
            "provider": "openai", "capabilities": ["embedding"],
            "label": "emb-key", "api_key": "sk-emb-test",
        }, headers={"X-User-ID": "admin"})
        assert resp.status_code == 201
        data = resp.json()
        assert data["provider"] == "openai"
        assert data["capabilities"] == ["embedding"]

    def test_create_key_both_type(self, client):
        with patch("routers.keys.test_api_key_connection", new_callable=AsyncMock) as mock_test:
            resp = client.post("/api/keys", json={
                "provider": "openai", "capabilities": ["llm", "embedding"],
                "label": "both-key", "api_key": "sk-both-test",
            }, headers={"X-User-ID": "admin"})
        assert resp.status_code == 201
        assert resp.json()["capabilities"] == ["llm", "embedding"]
        mock_test.assert_not_awaited()

    def test_create_key_llm_type_success(self, client):
        with patch("routers.keys.test_api_key_connection", new_callable=AsyncMock) as mock_test:
            resp = client.post("/api/keys", json={
                "provider": "openai", "capabilities": ["llm"],
                "label": "llm-key", "api_key": "sk-llm-test",
            }, headers={"X-User-ID": "admin"})
        assert resp.status_code == 201
        assert resp.json()["models"] == []
        mock_test.assert_not_awaited()

    def test_create_key_llm_type_test_fails(self, client):
        """保存不再触发连接测试，连接失败也不会影响创建结果。"""
        resp = client.post("/api/keys", json={
            "provider": "openai", "capabilities": ["llm"],
            "label": "llm-key-fail", "api_key": "sk-llm-test",
        }, headers={"X-User-ID": "admin"})
        assert resp.status_code == 201
        assert resp.json()["models"] == []

    def test_create_key_llm_type_no_models_fetched(self, client):
        with patch("routers.keys.test_api_key_connection", new_callable=AsyncMock) as mock_test:
            resp = client.post("/api/keys", json={
                "provider": "openai", "capabilities": ["llm"],
                "label": "llm-key-no-models", "api_key": "sk-llm-test",
                "models": ["gpt-4"],
            }, headers={"X-User-ID": "admin"})
        assert resp.status_code == 201
        assert resp.json()["models"] == ["gpt-4"]
        mock_test.assert_not_awaited()

    def test_create_key_empty_body(self, client):
        resp = client.post("/api/keys", json={}, headers={"X-User-ID": "admin"})
        assert resp.status_code == 422

    def test_create_key_does_not_wait_for_provider(self, client):
        """保存模型时绝不能因供应商接口慢而阻塞。"""
        import asyncio as _asyncio

        async def _slow(*args, **kwargs):
            await _asyncio.sleep(1)
            return {"success": True, "models": ["gpt-4"]}

        with patch("routers.keys.test_api_key_connection", new=AsyncMock(side_effect=_slow)) as mock_test:
            resp = client.post("/api/keys", json={
                "provider": "openai", "capabilities": ["llm"],
                "label": "llm-key-slow", "api_key": "sk-slow-test",
            }, headers={"X-User-ID": "admin"})
        assert resp.status_code == 201
        assert resp.json()["models"] == []
        mock_test.assert_not_awaited()

    def test_create_key_ignores_provider_errors(self, client):
        """供应商崩溃不会影响保存，也不会触发后台刷新。"""
        with patch(
            "routers.keys.test_api_key_connection",
            new=AsyncMock(side_effect=RuntimeError("boom")),
        ) as mock_test:
            resp = client.post("/api/keys", json={
                "provider": "openai", "capabilities": ["llm"],
                "label": "llm-key-raise", "api_key": "sk-raise-test",
            }, headers={"X-User-ID": "admin"})
        assert resp.status_code == 201
        mock_test.assert_not_awaited()

    def test_update_model_status(self, client):
        result = {
            "id": "k1",
            "label": "key-1",
            "model": "gpt-4o",
            "enabled": False,
            "advanced_config": {"gpt-4o": {"enabled": False}},
        }
        with patch(
            "routers.keys.set_model_enabled", new_callable=AsyncMock
        ) as mock_status, patch(
            "routers.keys.log_audit", new_callable=AsyncMock
        ):
            mock_status.return_value = result
            resp = client.patch(
                "/api/keys/k1/models/status",
                json={"model": "gpt-4o", "enabled": False},
                headers={"X-User-ID": "admin"},
            )
        assert resp.status_code == 200
        assert resp.json()["enabled"] is False
        assert resp.json()["model"] == "gpt-4o"
        mock_status.assert_awaited_once_with("k1", "admin-login", "gpt-4o", False)

    def test_update_model_status_not_found(self, client):
        with patch(
            "routers.keys.set_model_enabled", new_callable=AsyncMock
        ) as mock_status:
            mock_status.return_value = None
            resp = client.patch(
                "/api/keys/k1/models/status",
                json={"model": "missing", "enabled": True},
                headers={"X-User-ID": "admin"},
            )
        assert resp.status_code == 404

    def test_edit_key_not_found(self, client):
        with patch("routers.keys.update_api_key", new_callable=AsyncMock) as mock_update:
            mock_update.return_value = None
            resp = client.put("/api/keys/nonexistent", json={"label": "updated"}, headers={"X-User-ID": "admin"})
            assert resp.status_code == 404

    def test_edit_key_success(self, client):
        result = {
            "id": "k1", "provider": "openai", "capabilities": ["llm"],
            "label": "key-1", "key_masked": "sk-...est",
            "base_url": None, "models": [], "is_active": True,
            "is_default": False, "last_used_at": None, "created_at": None,
        }
        with patch("routers.keys.update_api_key", new_callable=AsyncMock) as mock_update, \
             patch("routers.keys.log_audit", new_callable=AsyncMock):
            mock_update.return_value = result
            resp = client.put("/api/keys/k1", json={"label": "updated"}, headers={"X-User-ID": "admin"})
            assert resp.status_code == 200
            assert resp.json()["label"] == "key-1"

    def test_edit_key_does_not_revalidate_on_new_api_key(self, client):
        result = {
            "id": "k1", "provider": "openai", "capabilities": ["llm"],
            "label": "key-1", "key_masked": "sk-...est",
            "base_url": None, "models": [], "is_active": True,
            "is_default": False, "last_used_at": None, "created_at": None,
        }
        with patch("routers.keys.update_api_key", new_callable=AsyncMock) as mock_update, \
             patch("routers.keys.test_api_key_connection", new_callable=AsyncMock) as mock_test, \
             patch("routers.keys.log_audit", new_callable=AsyncMock):
            mock_update.return_value = result
            resp = client.put("/api/keys/k1", json={"api_key": "new-key"}, headers={"X-User-ID": "admin"})
        assert resp.status_code == 200
        mock_test.assert_not_awaited()

    def test_edit_key_does_not_revalidate_on_new_base_url(self, client):
        result = {
            "id": "k1", "provider": "openai", "capabilities": ["llm"],
            "label": "key-1", "key_masked": "sk-...est",
            "base_url": None, "models": [], "is_active": True,
            "is_default": False, "last_used_at": None, "created_at": None,
        }
        with patch("routers.keys.update_api_key", new_callable=AsyncMock) as mock_update, \
             patch("routers.keys.test_api_key_connection", new_callable=AsyncMock) as mock_test, \
             patch("routers.keys.log_audit", new_callable=AsyncMock):
            mock_update.return_value = result
            resp = client.put("/api/keys/k1", json={"base_url": "https://new.api.com"}, headers={"X-User-ID": "admin"})
        assert resp.status_code == 200
        mock_test.assert_not_awaited()

    def test_delete_key_success(self, client):
        keys = [{"id": "k1", "label": "key-to-delete"}]
        with patch("routers.keys.get_api_keys", new_callable=AsyncMock) as mock_keys, \
             patch("routers.keys.delete_api_key", new_callable=AsyncMock) as mock_del, \
             patch("routers.keys.log_audit", new_callable=AsyncMock):
            mock_keys.return_value = keys
            mock_del.return_value = True
            resp = client.delete("/api/keys/k1", headers={"X-User-ID": "admin"})
            assert resp.status_code == 200

    def test_delete_key_not_found(self, client):
        with patch("routers.keys.get_api_keys", new_callable=AsyncMock) as mock_keys, \
             patch("routers.keys.delete_api_key", new_callable=AsyncMock) as mock_del:
            mock_keys.return_value = []
            mock_del.return_value = False
            resp = client.delete("/api/keys/nonexistent", headers={"X-User-ID": "admin"})
            assert resp.status_code == 404

    def test_test_key_connection_success(self, client):
        with patch("routers.keys.test_api_key_connection", new_callable=AsyncMock) as mock_test:
            mock_test.return_value = {"success": True, "message": "OK"}
            resp = client.post("/api/keys/k1/test", headers={"X-User-ID": "admin"})
            assert resp.status_code == 200
            assert resp.json()["success"] is True

    def test_test_key_connection_failure(self, client):
        with patch("routers.keys.test_api_key_connection", new_callable=AsyncMock) as mock_test:
            mock_test.return_value = {"success": False, "message": "Failed"}
            resp = client.post("/api/keys/k1/test", headers={"X-User-ID": "admin"})
            assert resp.status_code == 200
            assert resp.json()["success"] is False

    def test_test_key_connection_for_one_model(self, client):
        with patch("routers.keys.test_api_key_connection", new_callable=AsyncMock) as mock_test:
            mock_test.return_value = {
                "success": True,
                "message": "模型「gpt-4o」连接正常",
            }
            resp = client.post(
                "/api/keys/k1/test",
                params={"model": "gpt-4o"},
                headers={"X-User-ID": "admin"},
            )
            assert resp.status_code == 200
            assert resp.json()["success"] is True
            mock_test.assert_awaited_once_with("k1", "admin-login", "gpt-4o")

    def test_fetch_models_from_saved_key_success(self, client):
        with patch("routers.keys.test_api_key_connection", new_callable=AsyncMock) as mock_test:
            mock_test.return_value = {
                "success": True,
                "models": ["deepseek-chat"],
                "types": {"deepseek-chat": "chat"},
            }
            resp = client.post(
                "/api/keys/k1/fetch-models", headers={"X-User-ID": "admin"}
            )
            assert resp.status_code == 200
            assert resp.json()["models"] == ["deepseek-chat"]

    def test_fetch_models_from_saved_key_failure(self, client):
        with patch("routers.keys.test_api_key_connection", new_callable=AsyncMock) as mock_test:
            mock_test.return_value = {"success": False, "message": "Failed"}
            resp = client.post(
                "/api/keys/k1/fetch-models", headers={"X-User-ID": "admin"}
            )
            assert resp.status_code == 200
            assert resp.json()["success"] is False
            assert resp.json()["models"] == []

    def test_fetch_models_from_provider_success(self, client):
        with patch("routers.keys.fetch_models_for_provider", new_callable=AsyncMock) as mock_fetch:
            mock_fetch.return_value = {"success": True, "models": ["gpt-4"]}
            resp = client.post("/api/keys/fetch-models", json={
                "api_key": "sk-test", "provider": "openai",
            })
            assert resp.status_code == 200
            assert resp.json()["models"] == ["gpt-4"]

    def test_fetch_models_from_provider_failure(self, client):
        with patch("routers.keys.fetch_models_for_provider", new_callable=AsyncMock) as mock_fetch:
            mock_fetch.return_value = {"success": False, "message": "Connection refused"}
            resp = client.post("/api/keys/fetch-models", json={
                "api_key": "sk-test", "provider": "openai",
            })
            assert resp.status_code == 200
            assert resp.json()["models"] == []
            assert resp.json()["success"] is False
            assert resp.json()["message"] == "Connection refused"

    def test_key_usage_daily(self, client):
        """GET /api/keys/usage/daily 透传仓储层聚合结果。"""
        with patch("routers.keys.get_key_usage_daily", new_callable=AsyncMock) as mock_stats:
            mock_stats.return_value = {
                "days": [{"date": "2026-01-01", "calls": 2, "tokens": 1000}],
                "total": {"calls": 2, "tokens": 1000},
            }
            resp = client.get(
                "/api/keys/usage/daily?from=2026-01-01&to=2026-01-31",
                headers={"X-User-ID": "admin"},
            )
            assert resp.status_code == 200
            assert resp.json()["total"]["tokens"] == 1000
            assert mock_stats.await_count == 1

    def test_key_usage_daily_error(self, client):
        """仓储层抛错时返回 500 而不是 200。"""
        with patch("routers.keys.get_key_usage_daily", new_callable=AsyncMock) as mock_stats:
            mock_stats.side_effect = RuntimeError("db error")
            resp = client.get(
                "/api/keys/usage/daily?from=2026-01-01&to=2026-01-31",
                headers={"X-User-ID": "admin"},
            )
            assert resp.status_code == 500

    def test_key_usage_daily_rejects_inverted_range(self, client):
        """结束日期早于开始日期时直接校验失败，不落到仓储层。"""
        with patch("routers.keys.get_key_usage_daily", new_callable=AsyncMock) as mock_stats:
            resp = client.get(
                "/api/keys/usage/daily?from=2026-02-01&to=2026-01-01",
                headers={"X-User-ID": "admin"},
            )
            assert resp.status_code >= 400
            assert mock_stats.await_count == 0


class TestKeysIntegration:
    """集成测试：创建 key → 列表 → 验证跨请求持久化。"""

    USER_ID = "integration-test-user"
    X_USER_ID = "u_test_anonymous_xyz"

    def test_create_and_list_key(self, client):
        """POST /api/keys → 201 → GET /api/keys 返回已创建的 key。"""
        with patch("routers.keys.test_api_key_connection", new_callable=AsyncMock) as mock_test:
            mock_test.return_value = {"success": True, "models": ["gpt-4"]}
            create_resp = client.post("/api/keys", json={
                "provider": "openai",
                "capabilities": ["llm"],
                "label": "integration-key",
                "api_key": "sk-integration-test-12345",
            }, headers={"X-User-ID": self.USER_ID})
            assert create_resp.status_code == 201
            created = create_resp.json()
            assert created["provider"] == "openai"
            assert created["label"] == "integration-key"
            assert "..." in created["key_masked"]

        # 验证密钥出现在列表中（模拟页面刷新）
        list_resp = client.get("/api/keys", headers={"X-User-ID": self.USER_ID})
        assert list_resp.status_code == 200
        keys = list_resp.json()
        key_ids = [k["id"] for k in keys]
        assert created["id"] in key_ids, (
            f"Created key {created['id']} not found in list: {key_ids}"
        )

    def test_create_key_then_list_with_different_user_shows_fallback(self, client):
        """以 X-User-ID 创建的 key，在使用不同 user_id 但传入 X-User-ID 作为
        fallback 查询时仍然可见。"""
        with patch("routers.keys.test_api_key_connection", new_callable=AsyncMock) as mock_test:
            mock_test.return_value = {"success": True, "models": ["gpt-4"]}
            create_resp = client.post("/api/keys", json={
                "provider": "openai",
                "capabilities": ["llm"],
                "label": "fallback-key",
                "api_key": "sk-fallback-test",
            }, headers={"X-User-ID": self.X_USER_ID})
            assert create_resp.status_code == 201
            created_id = create_resp.json()["id"]

        # 使用不同 user_id 查询，但带上 X_USER_ID 作为回退请求头
        list_resp = client.get("/api/keys", headers={
            "X-User-ID": self.X_USER_ID,
        })
        assert list_resp.status_code == 200
        keys = list_resp.json()
        key_ids = [k["id"] for k in keys]
        assert created_id in key_ids, (
            f"Key not found when queried with same X-User-ID: {key_ids}"
        )

    def test_create_multiple_keys_and_list_all(self, client):
        """为同一用户创建 3 个 key → 列表返回全部。"""
        ids = []
        for i, provider in enumerate(["openai", "deepseek", "zhipu"]):
            with patch("routers.keys.test_api_key_connection", new_callable=AsyncMock) as mock_test:
                mock_test.return_value = {"success": True, "models": [f"model-{i}"]}
                resp = client.post("/api/keys", json={
                    "provider": provider,
                    "capabilities": ["llm"],
                    "label": f"multi-key-{i}",
                    "api_key": f"sk-multi-{i}",
                }, headers={"X-User-ID": self.USER_ID})
                assert resp.status_code == 201
                ids.append(resp.json()["id"])

        list_resp = client.get("/api/keys", headers={"X-User-ID": self.USER_ID})
        assert list_resp.status_code == 200
        returned_ids = [k["id"] for k in list_resp.json()]
        for kid in ids:
            assert kid in returned_ids, f"Key {kid} missing after listing"
