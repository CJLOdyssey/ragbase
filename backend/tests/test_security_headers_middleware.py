"""SecurityHeadersMiddleware 测试 —— 纯 ASGI 安全头。"""

from __future__ import annotations

import os

import pytest
from core.infra.security_headers_middleware import SecurityHeadersMiddleware
from starlette.applications import Starlette
from starlette.responses import PlainTextResponse
from starlette.routing import Route
from starlette.testclient import TestClient


def _build_app() -> Starlette:
    async def hello(request):
        return PlainTextResponse("hello")

    app = Starlette(routes=[Route("/", hello)])
    app.add_middleware(SecurityHeadersMiddleware)
    return app


@pytest.fixture
def client():
    return TestClient(_build_app())


class TestDefaultHeaders:
    """每个响应都会添加默认安全头。"""

    def test_x_content_type_options(self, client):
        resp = client.get("/")
        assert resp.headers.get("x-content-type-options") == "nosniff"

    def test_x_frame_options(self, client):
        resp = client.get("/")
        assert resp.headers.get("x-frame-options") == "DENY"

    def test_strict_transport_security(self, client):
        resp = client.get("/")
        assert resp.headers.get("strict-transport-security") == "max-age=31536000; includeSubDomains"


class TestExistingHeadersNotOverwritten:
    """如果应用已设置同名响应头，中间件不得覆盖它。"""

    def _build_app_with_pre_set_header(self) -> Starlette:
        async def pre_set(request):
            return PlainTextResponse("hello", headers={"x-frame-options": "SAMEORIGIN"})

        app = Starlette(routes=[Route("/", pre_set)])
        app.add_middleware(SecurityHeadersMiddleware)
        return app

    def test_existing_header_preserved(self):
        client = TestClient(self._build_app_with_pre_set_header())
        resp = client.get("/")
        # Must keep the app's value, not the default
        assert resp.headers.get("x-frame-options") == "SAMEORIGIN"

    def test_other_headers_still_added(self):
        client = TestClient(self._build_app_with_pre_set_header())
        resp = client.get("/")
        # Other headers not set by the app should still get defaults
        assert resp.headers.get("x-content-type-options") == "nosniff"
        assert resp.headers.get("strict-transport-security") == "max-age=31536000; includeSubDomains"


class TestEnvVarOverride:
    """设置环境变量会覆盖对应的响应头。"""

    ENV_KEY = "X_CONTENT_TYPE_OPTIONS"

    @pytest.fixture(autouse=True)
    def _cleanup(self):
        saved = os.environ.get(self.ENV_KEY)
        yield
        if saved is None:
            os.environ.pop(self.ENV_KEY, None)
        else:
            os.environ[self.ENV_KEY] = saved

    def test_override_header_value(self, client):
        os.environ[self.ENV_KEY] = "nosniff; charset=utf-8"
        # 需要新建客户端，使中间件读取新的环境变量值
        fresh_client = TestClient(_build_app())
        resp = fresh_client.get("/")
        assert resp.headers.get("x-content-type-options") == "nosniff; charset=utf-8"

    def test_skip_header_with_empty_string(self, client):
        os.environ[self.ENV_KEY] = ""
        fresh_client = TestClient(_build_app())
        resp = fresh_client.get("/")
        assert "x-content-type-options" not in resp.headers


class TestAllHeadersPresent:
    """正常响应中包含全部三个默认响应头。"""

    def test_three_default_headers(self, client):
        resp = client.get("/")
        assert resp.headers.get("x-content-type-options") == "nosniff"
        assert resp.headers.get("x-frame-options") == "DENY"
        assert resp.headers.get("strict-transport-security") == "max-age=31536000; includeSubDomains"


class TestMultiValueHeadersPreserved:
    """重复的响应头（例如多个 Set-Cookie）必须保留。"""

    def _build_app_with_dual_cookies(self) -> Starlette:
        async def dual(request):
            resp = PlainTextResponse("ok")
            resp.set_cookie("access_token", "a")
            resp.set_cookie("refresh_token", "b")
            return resp

        app = Starlette(routes=[Route("/", dual)])
        app.add_middleware(SecurityHeadersMiddleware)
        return app

    def test_dual_set_cookie_preserved(self):
        """两个 cookie 都必须发送 —— dict() 折叠会丢失其中一个。"""
        client = TestClient(self._build_app_with_dual_cookies())
        resp = client.get("/")
        cookies = resp.headers.get_list("set-cookie")
        assert len(cookies) == 2
        assert any(c.startswith("access_token=") for c in cookies)
        assert any(c.startswith("refresh_token=") for c in cookies)
