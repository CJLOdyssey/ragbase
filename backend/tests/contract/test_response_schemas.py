"""响应 schema 契约测试——验证关键端点的字段完整性。

针对真实后端运行（contract_client）：每次检查后立即清理创建的资源，
保证重复运行保持幂等。
"""

import pytest

pytestmark = pytest.mark.integration

# ── 契约测试的资源命名空间 ─────────────────────────────────────────────────────
_CONTRACT_PREFIX = "contract-"


class TestSessionCreateResponseSchema:
    async def test_create_session_response_has_required_fields(self, contract_client):
        r = await contract_client.post(
            "/api/sessions",
            json={"title": f"{_CONTRACT_PREFIX}test-session"},
        )
        assert r.status_code == 201
        body = r.json()
        assert "id" in body, "Missing 'id' field in session create response"
        assert "title" in body, "Missing 'title' field in session create response"
        await contract_client.delete(f"/api/sessions/{body['id']}")


class TestPromptCreateResponseSchema:
    async def test_create_prompt_response_has_required_fields(self, contract_client):
        r = await contract_client.post(
            "/api/prompts",
            json={
                "name": f"{_CONTRACT_PREFIX}test-prompt",
                "content": "测试提示词内容",
                "category": "general",
            },
        )
        assert r.status_code == 201
        body = r.json()
        assert "id" in body, "Missing 'id' field in prompt create response"
        assert "name" in body, "Missing 'name' field in prompt create response"
        await contract_client.delete(f"/api/prompts/{body['id']}")


class TestRunCreateResponseSchema:
    async def test_create_run_response_has_required_fields(
        self, contract_client, contract_user_key
    ):
        r = await contract_client.post(
            "/api/sessions",
            json={"title": f"{_CONTRACT_PREFIX}run-session"},
        )
        if r.status_code != 201:
            pytest.skip("session creation failed — cannot create run")
        session_id = r.json()["id"]
        r = await contract_client.post(
            "/api/runs",
            json={"requirement": "契约测试 run", "session_id": session_id},
        )
        await contract_client.delete(f"/api/sessions/{session_id}")
        if r.status_code == 400:
            # 缺少可用嵌入配置时按契约返回参数错误，这里校验错误响应本身。
            assert "API Key" in r.text or "嵌入" in r.text, r.text
            pytest.skip("环境未提供可用密钥，已按契约校验错误响应")
        assert r.status_code == 201
        body = r.json()
        assert "run_id" in body, "Missing 'run_id' in run create response"
        assert "session_id" in body, "Missing 'session_id' in run create response"
        assert "status" in body, "Missing 'status' in run create response"


# ═══════════════════════════════════════════════════════════════════════════════
# 列表端点返回原始数组
# ═══════════════════════════════════════════════════════════════════════════════


class TestListResponseShape:
    async def test_list_endpoints_return_arrays(self, contract_client):
        for path in ["/api/sessions", "/api/prompts", "/api/models", "/api/keys"]:
            r = await contract_client.get(path)
            assert r.status_code == 200, f"{path}: expected 200, got {r.status_code}"
            assert isinstance(r.json(), list), f"{path}: expected raw array"

    async def test_knowledge_items_list_returns_page_envelope(self, contract_client):
        r = await contract_client.get("/api/knowledge-items")
        assert r.status_code == 200
        body = r.json()
        assert set(body) == {"items", "total", "page", "page_size"}
        assert isinstance(body["items"], list)
        assert isinstance(body["total"], int)


# ═══════════════════════════════════════════════════════════════════════════════
# 所有端点遵循 Accept: application/json 请求头
# ═══════════════════════════════════════════════════════════════════════════════


class TestAcceptHeader:
    """验证端点遵循 Accept 头。"""

    ACCEPT_JSON = {"Accept": "application/json"}

    async def test_health_accepts_json(self, contract_client):
        r = await contract_client.get("/api/health", headers=self.ACCEPT_JSON)
        assert r.status_code == 200
        assert r.headers.get("content-type", "").startswith("application/json")

    async def test_openapi_accepts_json(self, contract_client):
        r = await contract_client.get("/openapi.json", headers=self.ACCEPT_JSON)
        assert r.status_code == 200
        assert r.headers.get("content-type", "").startswith("application/json")

    async def test_list_endpoints_accept_json(self, contract_client):
        for path in ["/api/sessions", "/api/models", "/api/prompts"]:
            r = await contract_client.get(path, headers=self.ACCEPT_JSON)
            assert r.status_code == 200
            assert r.headers.get("content-type", "").startswith("application/json")


# ═══════════════════════════════════════════════════════════════════════════════
# 列表响应中的每一项都含 id 字段
# ═══════════════════════════════════════════════════════════════════════════════


class TestListItemHasId:
    """验证每个列表响应中的每一项都含有 'id' 字段。"""

    async def _ids_present(self, items: list[object]) -> None:
        for i, item in enumerate(items):
            assert isinstance(item, dict), f"Item {i} is not a dict: {type(item)}"
            assert "id" in item, f"Item {i} ({item.get('name', '')}) missing 'id' field"

    async def test_sessions_list_items_have_id(self, contract_client):
        r = await contract_client.get("/api/sessions")
        assert r.status_code == 200
        items = r.json()
        if items:
            await self._ids_present(items)

    async def test_prompts_list_items_have_id(self, contract_client):
        r = await contract_client.get("/api/prompts")
        assert r.status_code == 200
        items = r.json()
        if items:
            await self._ids_present(items)

    async def test_keys_list_items_have_id(self, contract_client):
        r = await contract_client.get("/api/keys")
        assert r.status_code == 200
        items = r.json()
        if items:
            await self._ids_present(items)
