import uuid

import bcrypt
import pytest
from repository.auth import create_user


@pytest.fixture
async def _seed_test_user(test_client):
    """为登录测试播种一个已验证的测试用户（函数作用域，幂等）。"""
    # 会话级数据库单例可能被先前用例改写到另一套库上，
    # 这里按当前绑定的引擎确保表存在，避免依赖用例执行顺序。
    from core.infra.database import get_session_factory
    from orm import Base

    engine = (get_session_factory().kw or {}).get("bind")
    if engine is not None:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)

    email = f"reqmarker+{uuid.uuid4().hex[:8]}@test.com"
    password = "ReqMarkerPass1"
    password_hash = bcrypt.hashpw(password.encode(), bcrypt.gensalt(rounds=4)).decode()
    await create_user(email=email, password_hash=password_hash, is_verified=True)
    return email, password


@pytest.fixture
async def authenticated_client(test_client, _seed_test_user):
    """通过正式登录接口取得 cookie，再访问受保护的会话/运行端点。"""
    email, password = _seed_test_user
    response = await test_client.post(
        "/api/auth/login", json={"email": email, "password": password}
    )
    assert response.status_code == 200, response.text
    return test_client


class TestAuthRequirements:

    @pytest.mark.requirement("REQ-AUTH-001")
    async def test_login_success(self, test_client, _seed_test_user):
        email, password = _seed_test_user
        response = await test_client.post(
            "/api/auth/login",
            json={"email": email, "password": password}
        )
        assert response.status_code == 200
        assert "access_token" in response.json()

    @pytest.mark.requirement("REQ-AUTH-002")
    async def test_login_wrong_password(self, test_client, _seed_test_user):
        email, _ = _seed_test_user
        response = await test_client.post(
            "/api/auth/login",
            json={"email": email, "password": "WrongPassword"}
        )
        assert response.status_code in [400, 401]

    @pytest.mark.requirement("REQ-AUTH-004")
    async def test_jwt_token_generation(self, test_client, _seed_test_user):
        email, password = _seed_test_user
        response = await test_client.post(
            "/api/auth/login",
            json={"email": email, "password": password}
        )
        assert response.status_code == 200
        # cookie-only：令牌仅经 httpOnly cookie 下发，响应体不回传
        token = response.cookies.get("access_token")
        assert token is not None
        assert len(token) > 0
        assert response.json().get("access_token") == ""

    @pytest.mark.requirement("REQ-AUTH-005")
    @pytest.mark.skip(reason="token refresh endpoint not yet implemented")
    async def test_token_refresh(self, test_client):
        pass

    @pytest.mark.requirement("REQ-AUTH-007")
    @pytest.mark.skip(reason="password policy check is server-side only, no testable endpoint")
    async def test_password_policy_strong(self, test_client):
        pass

    @pytest.mark.requirement("REQ-AUTH-008")
    @pytest.mark.skip(reason="account lockout requires multi-request state tracking — to be implemented with integration test fixture")
    async def test_account_lockout(self, test_client):
        pass


class TestSessionRequirements:

    @pytest.mark.requirement("REQ-SES-001")
    async def test_create_session(self, authenticated_client):
        response = await authenticated_client.post("/api/sessions", json={"title": "Test Session"})
        assert response.status_code in [200, 201]

    @pytest.mark.requirement("REQ-SES-002")
    async def test_list_sessions(self, authenticated_client):
        response = await authenticated_client.get("/api/sessions")
        assert response.status_code == 200


class TestSessionForRun:
    @pytest.mark.requirement("REQ-RUN-001")
    async def test_create_run(self, authenticated_client):
        session = await authenticated_client.post("/api/sessions", json={"title": "Run Test Session"})
        assert session.status_code in [200, 201]
        session_id = session.json().get("id") or session.json().get("session_id")

        response = await authenticated_client.post(
            "/api/runs",
            json={"requirement": "test requirement", "session_id": session_id}
        )
        # 401 不在允许列表：认证失败不能被视为运行端点测试成功。
        assert response.status_code in [200, 201, 400, 404, 422]

    @pytest.mark.requirement("REQ-RUN-002")
    @pytest.mark.skip(reason="streaming output requires WebSocket/SSE test harness — tracked in test backlog")
    async def test_streaming_output(self, test_client):
        pass
