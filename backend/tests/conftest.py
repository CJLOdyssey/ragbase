"""E2E 测试共享的夹具和辅助函数。"""

import contextlib
import os
import string
import subprocess
import sys
import uuid
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

# 在导入任何 core 模块前强制清理测试环境。
# core/infra/database.py 在导入时读取 DATABASE_URL（及其他变量）；
# 宿主机 shell 中污染的 DATABASE_URL（例如 opencode 自身的
# skill-tracker.db）否则会泄漏到每个测试 worker。
_TEST_REDIS_URL = os.environ.get("RAGBASE_TEST_REDIS_URL", "redis://127.0.0.1:6380/0")

# 集成契约夹具需要直接读写 CI job 注入的真实数据库；常规测试仍强制内存 SQLite。
_USE_REAL_DB = os.environ.get("RAGBASE_TEST_REAL_DB") == "1"
if _USE_REAL_DB and not os.environ.get("DATABASE_URL"):
    raise RuntimeError("RAGBASE_TEST_REAL_DB=1 需要同时设置 DATABASE_URL")
_TEST_DATABASE_URL = os.environ["DATABASE_URL"] if _USE_REAL_DB else "sqlite+aiosqlite:///:memory:"

os.environ.update({
    # auth 流程（register/login）无条件签发 token（_create_auth_response），
    # 空 AUTH_SECRET 会让 PyJWT>=2.12 抛 InvalidKeyError。测试统一给足长密钥。
    "AUTH_SECRET": "test-secret-0123456789abcdef0123456789",
    "DATABASE_URL": _TEST_DATABASE_URL,
    "REDIS_URL": _TEST_REDIS_URL,
    "CELERY_BROKER_URL": _TEST_REDIS_URL,
    "CELERY_RESULT_BACKEND": _TEST_REDIS_URL,
    "KEY_VAULT_SECRET": "0123456789abcdef0123456789abcdef",
    "RATE_LIMIT": "9999",
    "CHECKPOINTER_BACKEND": "memory",
    "DATABASE_POOL_SIZE": "0",
})

from _global_state import capture_global_state, patch_test_globals, restore_global_state
from core.infra.database import Base  # type: ignore[attr-defined]
from core.infra.redis_sentinel import (
    create_redis as _original_create_redis,  # noqa: F401 — saved before test_client patches it
)

_base = Path(__file__).parent.parent
if str(_base) not in sys.path:
    sys.path.insert(0, str(_base))

# 将 backend.X 别名为 X，使 "broker.get_redis" 这类 mock 路径可解析
import importlib as _il

import backend as _backend_mod

_backend_src = _base / 'src'
for _p in _backend_src.iterdir():
    if _p.is_dir() and (_p / '__init__.py').exists() and not _p.name.startswith('_'):
        _mod = _il.import_module(_p.name)
        sys.modules[f'backend.{_p.name}'] = _mod
        setattr(_backend_mod, _p.name, _mod)

# 注册需求覆盖率插件
from .requirement_coverage import (  # noqa: F401
    pytest_addoption,
    pytest_collection_modifyitems,
    pytest_configure,
    pytest_runtest_makereport,
    pytest_sessionfinish,
)

# flaky_test may be unavailable in merge/test contexts — import gracefully
try:
    from conftest_flaky import flaky_test  # noqa: F401
except (ImportError, SyntaxError):
    def flaky_test(**kwargs):  # type: ignore[no-redef]
        """当 conftest_flaky 不可用时的空操作回退。"""
        return lambda fn: fn

#: ragbase 后端实际监听端口（systemd，见 AGENTS.md 端口表）。
BASE = os.environ.get("E2E_BASE_URL", "http://localhost:8081")

# Test user credentials for rbac mode
TEST_EMAIL = "e2e@test.com"
TEST_PASSWORD = "Test@1234"


def _rid(prefix: str = "test") -> str:
    suffix = uuid.uuid4().hex[:8]
    clean_suffix = "".join(c for c in suffix if c in string.ascii_lowercase)
    clean_prefix = "".join(c for c in prefix if c in string.ascii_lowercase + "_")
    result = f"{clean_prefix}_{clean_suffix}" if clean_suffix else f"{clean_prefix}_x"
    return result


#: 后端默认 REDIS_URL 指向 db 0（redis://localhost:6380/0）——
#: 限流/验证码 key 都在 db 0（auth:* 命名空间）。
_REDIS_DB = "0"


def _clear_rate_limits() -> None:
    try:
        out = subprocess.run(
            ["docker", "exec", "ragbase-redis", "redis-cli", "-n", _REDIS_DB, "KEYS", "*"],
            capture_output=True, text=True, timeout=5,
        )
        if out.stdout.strip():
            keys = out.stdout.strip().split("\n")
            subprocess.run(
                ["docker", "exec", "ragbase-redis", "redis-cli", "-n", _REDIS_DB, "DEL"] + keys,
                capture_output=True, timeout=5,
            )
    except Exception:
        pass


_COOKIE_CACHE: httpx.Cookies | None = None


def _obtain_cookies() -> httpx.Cookies | None:
    """获取 rbac 模式下的认证 Cookie（仅通过 Cookie 传递）。

    先尝试 POST /api/auth/login。如果失败（用户尚未注册），
    则执行完整的注册流程，通过 docker exec
    从 Redis 读取验证码。Cookie 会被全局缓存，
    因此该流程每个会话最多执行一次。
    """
    global _COOKIE_CACHE
    if _COOKIE_CACHE is not None:
        return _COOKIE_CACHE

    c = httpx.Client(base_url=BASE, timeout=15)
    try:
        cfg = c.get("/api/auth/config").json()
        if cfg.get("mode") != "rbac":
            return None

        resp = c.post("/api/auth/login", json={"email": TEST_EMAIL, "password": TEST_PASSWORD})
        if resp.status_code == 200:
            _COOKIE_CACHE = resp.cookies
            return _COOKIE_CACHE

        # 登录失败 → 注册新用户
        _clear_rate_limits()
        _delete_redis("auth:verify:e2e@test.com")
        c.post("/api/auth/send-register-code", json={"email": TEST_EMAIL})
        codes = _read_redis("auth:verify:e2e@test.com")
        code = codes[0] if codes else None
        if code:
            resp = c.post(
                "/api/auth/register",
                json={"email": TEST_EMAIL, "code": code, "password": TEST_PASSWORD},
            )
            if resp.status_code == 201:
                _COOKIE_CACHE = resp.cookies
                return _COOKIE_CACHE
            resp = c.post("/api/auth/login", json={"email": TEST_EMAIL, "password": TEST_PASSWORD})
            if resp.status_code == 200:
                _COOKIE_CACHE = resp.cookies
                return _COOKIE_CACHE
    except Exception:
        pass
    finally:
        c.close()

    # 标记失败，避免每次测试都重试
    _COOKIE_CACHE = httpx.Cookies()
    return None


def _attach_auth(client: httpx.Client) -> None:
    cookies = _obtain_cookies()
    if cookies:
        client.cookies.update(cookies)


def _cleanup(*ids_and_endpoints: tuple[str, str]) -> None:
    c = httpx.Client(base_url=BASE, timeout=10)
    _attach_auth(c)
    for eid, ep in ids_and_endpoints:
        with contextlib.suppress(Exception):
            c.delete(f"{ep}/{eid}")
    c.close()


def _read_redis(pattern: str) -> list[str]:
    """通过 docker exec 读取匹配指定模式的 Redis 值。"""
    try:
        out = subprocess.run(
            ["docker", "exec", "ragbase-redis", "redis-cli", "-n", _REDIS_DB, "KEYS", pattern],
            capture_output=True, text=True, timeout=5,
        )
        if not out.stdout.strip():
            return []
        keys = out.stdout.strip().split("\n")
        vals = subprocess.run(
            ["docker", "exec", "ragbase-redis", "redis-cli", "-n", _REDIS_DB, "MGET"] + keys,
            capture_output=True, text=True, timeout=5,
        )
        return [v for v in vals.stdout.strip().split("\n") if v]
    except Exception:
        return []


def _delete_redis(pattern: str) -> None:
    """通过 docker exec 删除匹配指定模式的 Redis 键。"""
    try:
        out = subprocess.run(
            ["docker", "exec", "ragbase-redis", "redis-cli", "-n", _REDIS_DB, "KEYS", pattern],
            capture_output=True, text=True, timeout=5,
        )
        if out.stdout.strip():
            subprocess.run(
                ["docker", "exec", "ragbase-redis", "redis-cli", "-n", _REDIS_DB, "DEL"]
                + out.stdout.strip().split("\n"),
                capture_output=True, timeout=5,
            )
    except Exception:
        pass


class Api:
    def __init__(self, base: str = BASE):
        self.client = httpx.Client(base_url=base, timeout=30)

    def get(self, path: str, **kw: Any) -> httpx.Response:
        return self.client.get(path, **kw)

    def post(self, path: str, json: object = None, **kw: Any) -> httpx.Response:
        return self.client.post(path, json=json, **kw)

    def put(self, path: str, json: object = None, **kw: Any) -> httpx.Response:
        return self.client.put(path, json=json, **kw)

    def delete(self, path: str, **kw: Any) -> httpx.Response:
        return self.client.delete(path, **kw)

    def close(self) -> None:
        self.client.close()


@pytest.fixture
def api() -> Any:
    a = Api()
    _attach_auth(a.client)
    yield a
    a.close()


@pytest.fixture(scope="session")
def event_loop() -> Any:
    """供异步夹具使用的会话级事件循环。"""
    import asyncio
    loop = asyncio.get_event_loop_policy().new_event_loop()
    yield loop
    loop.close()


@pytest.fixture(autouse=True)
def _guard_global_singletons() -> Any:
    """恢复单个测试期间被修改的进程级全局单例。

    受管理的重写器已经通过 ``patch_test_globals`` /
    ``patch.object`` 恢复（会话级 ``test_client``、
    routers/repository/observability 夹具）。此保护属于纵深防御：
    在此 xdist worker 上的下一个测试开始之前，
    任何对 ``core.infra.database`` / ``core.app_lifespan`` 全局变量的非托管修改
    都会被回滚。根 conftest 运行于最外层，因此其 teardown 在所有更内层夹具各自的
    恢复之后执行——两者最终总会收敛到同一状态。

    关于快照时机：本夹具为函数作用域 autouse，在 session 级 ``test_client``
    之后执行，因此快照包含 test_client 的 session patch。这是**有意**的——
    本守卫的职责是清理「单个测试内的非托管修改」，session 级 patch 由
    test_client 自己的 teardown 恢复。两层各自恢复自己负责的状态，不冲突。
    """
    snapshot = capture_global_state()
    yield
    restore_global_state(snapshot)


@pytest.fixture(scope="session")
async def test_client() -> Any:
    """由内存 SQLite 支撑的 FastAPI TestClient。

    通过打补丁替换数据库引擎/会话工厂单例以及 Redis 依赖，
    使完整的 FastAPI 应用无需外部基础设施即可运行。
    表在每个会话中创建一次；所有被替换的全局变量在 teardown 时
    恢复。
    """
    # ── 1. Patch Redis BEFORE app import ────────────────────────────
    # Patch create_redis (the low-level connection factory) instead of
    # get_redis — some callers (login.py, password.py, register.py)
    # import get_redis via `from broker import get_redis` at
    # module level, creating local references that a later patch on
    # backend.broker.get_redis cannot override.  create_redis is always
    # looked up from its module at call time, so a single patch covers
    # every code path.
    from unittest.mock import AsyncMock, patch

    session_redis = AsyncMock()
    session_redis.incr.return_value = 1
    session_redis.expire.return_value = True
    session_redis.publish.return_value = 1

    patch_redis = patch("core.infra.redis_sentinel.create_redis", return_value=session_redis)
    patch_redis.start()

    # ── 2. 搭建内存 SQLite 数据库 ─────────────────────────
    # sqlite+aiosqlite:// 默认使用 StaticPool（单一共享连接），
    # 因此此处建的表在整个会话期间都可见。
    engine = create_async_engine("sqlite+aiosqlite://", echo=False)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    factory = async_sessionmaker(engine, expire_on_commit=False)

    # ── 3. 将两个单例都重绑定到会话引擎 ─────────────
    # 过去只覆盖 _async_session_factory 会导致
    # get_async_engine() 的调用方指向另一个没有表的内存
    # 数据库（脑裂）。两个全局变量必须指向同一引擎，
    # 且 fixture 结束时都必须恢复。
    patch_test_globals_ctx = patch_test_globals(
        db={"_async_engine": engine, "_async_session_factory": factory}
    )
    patch_test_globals_ctx.__enter__()

    try:
        # ── 4. 导入应用并创建 ASGI 客户端 ────────────────
        from core.app import app
        from httpx import ASGITransport, AsyncClient

        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            try:
                yield client
            finally:
                patch_redis.stop()
    finally:
        await engine.dispose()
        patch_test_globals_ctx.__exit__(None, None, None)


@pytest.fixture(scope="session")
async def db_engine(test_client: Any) -> None:
    """为同时请求 ``db_engine`` 的测试提供的配套夹具。

    实际数据库已由 ``test_client`` 配置好；此夹具仅用于满足
    同时请求两者的测试函数签名。
    """
    return None


# ── Integration test skip helper ──────────────────────────────────────────────


@pytest.hookimpl(tryfirst=True)
def pytest_runtest_setup(item: pytest.Item) -> None:
    """后端不可达时跳过 @pytest.mark.integration 测试。

    任何 HTTP 响应（包括 401）都证明后端可达——鉴权中间件保护了大多数路由，
    因此简单的探测请求不应要求返回 200。
    """
    if item.get_closest_marker("integration") is None:
        return
    try:
        httpx.get(f"{BASE}/api/models", timeout=3)
    except Exception:
        pytest.skip("Backend not available (connection failed)")


# ── Test data factories ──────────────────────────────────────────────────────
from tests.factories import (  # noqa: E402
    prompt_factory,
    session_factory,
)


@pytest.fixture
def session_data():
    return session_factory


@pytest.fixture
def prompt_data():
    return prompt_factory
