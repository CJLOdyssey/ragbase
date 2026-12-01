"""Profile 测试 — 从 test_routers_auth.py 拆分而来。"""

from unittest.mock import AsyncMock, MagicMock, patch


class TestAuthProfile:
    """来自 coverage_boost 的 Profile 相关测试。"""

    def test_auth_config(self, client):
        resp = client.get("/api/auth/config")
        assert resp.status_code == 200
        data = resp.json()
        assert "enabled" in data
        assert "mode" in data

    def test_me(self, client):
        resp = client.get("/api/auth/me")
        assert resp.status_code == 200
        data = resp.json()
        assert "id" in data
        assert "email" in data
        assert "roles" in data

    def test_me_user_not_found(self, client):
        with patch("routers.auth.profile.get_user_by_email", new_callable=AsyncMock, return_value=None), \
             patch("routers.auth.profile.get_user_by_id", new_callable=AsyncMock, return_value=None):
            resp = client.get("/api/auth/me")
            assert resp.status_code == 404

    def test_me_fallback_to_id(self, client):
        mock_user = MagicMock()
        mock_user.id = "u1"
        mock_user.email = "test@test.com"
        mock_user.username = "test"
        mock_user.is_verified = True
        with patch("routers.auth.profile.get_user_by_email", new_callable=AsyncMock, return_value=None), \
             patch("routers.auth.profile.get_user_by_id", new_callable=AsyncMock, return_value=mock_user), \
             patch("routers.auth.profile.get_user_roles", new_callable=AsyncMock, return_value=["admin"]):
            resp = client.get("/api/auth/me")
            assert resp.status_code == 200

    def test_merge_guest_data_removed(self, client):
        resp = client.post("/api/auth/merge", json={"guest_id": "guest-123"})
        assert resp.status_code == 404
