"""Versions 路由测试 — 由 test_coverage_boost、test_coverage_gaps、test_remaining_coverage 合并而来。"""

import pytest

pytestmark = pytest.mark.unit



class TestVersions:
    """合并：TestVersions + TestVersionsGaps + TestVersionsRemainingGaps。"""

    def test_list_versions(self, client):
        resp = client.get("/api/versions/prompt/test-resource")
        assert resp.status_code == 200
        assert isinstance(resp.json(), list)

    def test_list_versions_unknown_resource_type_rejected(self, client):
        # 未注册的资源类型会被提前拒绝
        # 而不是盲目查询。
        resp = client.get("/api/versions/unknown/test-resource")
        assert resp.status_code == 400
        assert resp.json()["detail"]["error"]["code"] == "GENERAL_002"

    def test_create_version(self, client):
        resp = client.post("/api/versions", json={
            "resource_type": "prompt",
            "resource_id": "prompt-1",
            "snapshot": {"name": "test"},
        })
        assert resp.status_code == 201
        assert resp.json()["resource_type"] == "prompt"

    def test_create_version_unknown_resource_type_rejected(self, client):
        resp = client.post("/api/versions", json={
            "resource_type": "unknown",
            "resource_id": "unknown-1",
            "snapshot": {"name": "test"},
        })
        assert resp.status_code == 400
        assert resp.json()["detail"]["error"]["code"] == "GENERAL_002"

    def test_get_version_found(self, client):
        resp = client.post("/api/versions", json={
            "resource_type": "prompt",
            "resource_id": "prompt-2",
            "snapshot": {"name": "test"},
        })
        version_id = resp.json()["id"]
        resp = client.get(f"/api/versions/detail/{version_id}")
        assert resp.status_code == 200

    def test_get_version_not_found(self, client):
        # /detail 必须匹配详情路由，而不能被
        # 参数化路由 /{resource_type}/{resource_id} 吞掉。
        resp = client.get("/api/versions/detail/nonexistent")
        assert resp.status_code == 404
