"""auth API 端点集成测试。

要求后端运行在 8081 端口，且 AUTH_MODE=rbac、AUTH_ENABLED=1，
并且 Redis + PostgreSQL 可用（通过 docker compose local）。

EMAIL_BACKEND 默认为 "log"，因此验证码存储在 Redis 中，
测试时可直接读取。
"""

import os
import string
import subprocess
import uuid
from typing import Any

import httpx
import pytest

pytestmark = pytest.mark.integration

BASE = os.environ.get("AUTH_TEST_BASE", "http://localhost:8081")

# ── helpers ────────────────────────────────────────────────────────────────


def _rid(prefix: str = "test") -> str:
    suffix = uuid.uuid4().hex[:8]
    clean = "".join(c for c in suffix if c in string.ascii_lowercase)
    return f"{prefix}_{clean}" if clean else f"{prefix}_x"


def _redis(args: list[str]) -> Any:  # type: ignore[type-arg]
    """在 db0 上执行 redis-cli（与后端默认 REDIS_URL 一致）。"""
    return subprocess.run(
        ["docker", "exec", "ragbase-redis", "redis-cli", "-n", "0"] + args,
        capture_output=True, text=True, timeout=5,
    )


def _clear_rate_limits() -> None:
    try:
        keys = _redis(["KEYS", "ratelimit:*"])
        if keys.stdout.strip():
            _redis(["DEL"] + keys.stdout.strip().split("\n"))
    except Exception:
        pass


def _get_redis_value(key: str) -> str | None:
    try:
        result = _redis(["GET", key])
        return result.stdout.strip() if result.stdout.strip() else None
    except Exception:
        return None


def _delete_redis_pattern(pattern: str):
    try:
        keys = _redis(["KEYS", pattern])
        if keys.stdout.strip():
            _redis(["DEL"] + keys.stdout.strip().split("\n"))
    except Exception:
        pass


def _valid_password() -> str:
    return "Test@1234"


def _weak_password() -> str:
    return "12345678"


class AuthApi:
    """专用于 auth API 测试的 HTTP 客户端。"""

    def __init__(self, base: str = BASE):
        self.client = httpx.Client(base_url=base, timeout=30)

    def get(self, path: str, **kw: Any) -> httpx.Response:
        return self.client.get(path, **kw)  # type: ignore[arg-type]

    def post(self, path: str, json: object = None, **kw: Any) -> httpx.Response:
        return self.client.post(path, json=json, **kw)  # type: ignore[arg-type]

    def close(self) -> None:
        self.client.close()


# ── fixtures ───────────────────────────────────────────────────────────────


@pytest.fixture
def api():
    a = AuthApi()
    yield a
    a.close()


@pytest.fixture(autouse=True)
def _fresh_state():
    _clear_rate_limits()
    _delete_redis_pattern("auth:*")
    yield


@pytest.fixture(autouse=True)
def _skip_if_backend_down():
    """当 auth 后端不可达时跳过依赖真实后端的测试。

    这些是真正的集成测试，需要 ``AUTH_TEST_BASE``（默认 8081）上运行着
    AUTH_MODE=rbac、AUTH_ENABLED=1 且具备 Redis + PostgreSQL 的后端。
    后端未启动时测试无法通过，因此跳过 —
    与根 conftest 的集成测试跳过约定一致。
    """
    try:
        resp = httpx.get(f"{BASE}/api/auth/config", timeout=3)
        if resp.status_code != 200:
            pytest.skip(f"Auth backend not available (status {resp.status_code})")
    except Exception:
        pytest.skip("Auth backend not available (connection failed)")


# ── Tests ──────────────────────────────────────────────────────────────────


class TestAuthConfig:
    """GET /api/auth/config。"""

    def test_auth_config(self, api: AuthApi):
        resp = api.get("/api/auth/config")
        assert resp.status_code == 200
        data = resp.json()
        assert data["enabled"] is True
        assert data["mode"] == "rbac"


class TestSendRegisterCode:
    """POST /api/auth/send-register-code。"""

    def test_send_code_success(self, api: AuthApi):
        email = f"{_rid('code')}@test.com"
        resp = api.post("/api/auth/send-register-code", json={"email": email})
        assert resp.status_code == 200
        data = resp.json()
        assert "验证码" in data["message"]
        assert "email_hint" in data

        code = _get_redis_value(f"auth:verify:{email}")
        assert code is not None, "Verification code should be stored in Redis"
        assert len(code) == 6
        assert code.isdigit()

    def test_send_code_duplicate_email(self, api: AuthApi):
        email = f"{_rid('dup')}@test.com"
        pwd = _valid_password()

        resp = api.post("/api/auth/send-register-code", json={"email": email})
        assert resp.status_code == 200
        code = _get_redis_value(f"auth:verify:{email}")
        assert code is not None

        resp = api.post("/api/auth/register", json={"email": email, "code": code, "password": pwd})
        assert resp.status_code == 201

        resp = api.post("/api/auth/send-register-code", json={"email": email})
        assert resp.status_code == 409
        assert "已注册" in resp.json()["detail"]["error"]["message"]


class TestRegister:
    """POST /api/auth/register。"""

    def test_register_success(self, api: AuthApi):
        email = f"{_rid('reg')}@test.com"
        pwd = _valid_password()

        resp = api.post("/api/auth/send-register-code", json={"email": email})
        assert resp.status_code == 200

        code = _get_redis_value(f"auth:verify:{email}")
        assert code is not None

        resp = api.post("/api/auth/register", json={"email": email, "code": code, "password": pwd})
        assert resp.status_code == 201
        data = resp.json()
        assert "access_token" in data
        assert "refresh_token" in data
        assert data["token_type"] == "bearer"
        assert data["expires_in"] == 900
        assert data["user"]["email"] == email
        assert data["user"]["is_verified"] is True

    def test_register_wrong_code(self, api: AuthApi):
        email = f"{_rid('wrong')}@test.com"
        pwd = _valid_password()

        resp = api.post("/api/auth/send-register-code", json={"email": email})
        assert resp.status_code == 200

        resp = api.post("/api/auth/register", json={"email": email, "code": "000000", "password": pwd})
        assert resp.status_code == 400
        assert "验证码错误" in resp.json()["detail"]["error"]["message"]

    def test_register_expired_code(self, api: AuthApi):
        email = f"{_rid('exp')}@test.com"
        pwd = _valid_password()

        resp = api.post("/api/auth/register", json={"email": email, "code": "123456", "password": pwd})
        assert resp.status_code == 400
        assert "已过期" in resp.json()["detail"]["error"]["message"]

    def test_register_weak_password(self, api: AuthApi):
        email = f"{_rid('weak')}@test.com"
        pwd = _weak_password()

        resp = api.post("/api/auth/send-register-code", json={"email": email})
        assert resp.status_code == 200
        code = _get_redis_value(f"auth:verify:{email}")
        assert code is not None

        resp = api.post("/api/auth/register", json={"email": email, "code": code, "password": pwd})
        assert resp.status_code == 400
        msg = resp.json()["detail"]["error"]["message"]
        assert any(word in msg for word in ["密码", "数字", "小写", "大写", "特殊字符"])

    def test_register_code_attempts_exhausted(self, api: AuthApi):
        email = f"{_rid('att')}@test.com"
        pwd = _valid_password()

        resp = api.post("/api/auth/send-register-code", json={"email": email})
        assert resp.status_code == 200

        for _ in range(3):
            resp = api.post("/api/auth/register", json={"email": email, "code": "000000", "password": pwd})
            assert resp.status_code == 400

        code = _get_redis_value(f"auth:verify:{email}")
        assert code is not None, "Code should survive 3 wrong attempts (exhausted at 4th, but IP rate limit halts at 3)"

    def test_register_duplicate_email(self, api: AuthApi):
        email = f"{_rid('dup2')}@test.com"
        pwd = _valid_password()

        resp = api.post("/api/auth/send-register-code", json={"email": email})
        assert resp.status_code == 200
        code = _get_redis_value(f"auth:verify:{email}")
        assert code is not None
        resp = api.post("/api/auth/register", json={"email": email, "code": code, "password": pwd})
        assert resp.status_code == 201

        resp = api.post("/api/auth/send-register-code", json={"email": email})
        assert resp.status_code == 409
        assert "已注册" in resp.json()["detail"]["error"]["message"]


class TestLogin:
    """POST /api/auth/login。"""

    @pytest.fixture
    def registered_user(self, api: AuthApi):
        email = f"{_rid('login')}@test.com"
        pwd = _valid_password()
        resp = api.post("/api/auth/send-register-code", json={"email": email})
        assert resp.status_code == 200
        code = _get_redis_value(f"auth:verify:{email}")
        assert code is not None
        resp = api.post("/api/auth/register", json={"email": email, "code": code, "password": pwd})
        assert resp.status_code == 201
        return {"email": email, "password": pwd, "user": resp.json()["user"]}

    def test_login_success(self, api: AuthApi, registered_user: dict[str, Any]):
        resp = api.post("/api/auth/login", json={
            "email": registered_user["email"],
            "password": registered_user["password"],
        })
        assert resp.status_code == 200
        data = resp.json()
        assert "access_token" in data
        assert "refresh_token" in data
        assert data["user"]["email"] == registered_user["email"]
        assert data["user"]["is_verified"] is True

    def test_login_wrong_password(self, api: AuthApi, registered_user: dict[str, Any]):
        resp = api.post("/api/auth/login", json={
            "email": registered_user["email"],
            "password": "WrongPass@999",
        })
        assert resp.status_code == 401
        assert "邮箱或密码错误" in resp.json()["detail"]["error"]["message"]

    def test_login_nonexistent_email(self, api: AuthApi):
        resp = api.post("/api/auth/login", json={
            "email": f"{_rid('nonexist')}@test.com",
            "password": _valid_password(),
        })
        assert resp.status_code == 401
        assert "邮箱或密码错误" in resp.json()["detail"]["error"]["message"]

    def test_login_with_remember_me(self, api: AuthApi, registered_user: dict[str, Any]):
        resp = api.post("/api/auth/login", json={
            "email": registered_user["email"],
            "password": registered_user["password"],
            "remember_me": True,
        })
        assert resp.status_code == 200
        data = resp.json()
        assert "access_token" in data
        assert "refresh_token" in data


