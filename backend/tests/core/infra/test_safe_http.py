"""S14: 连接时 pin IP、SNI/Host 保留与逐跳重定向测试。"""

from unittest.mock import AsyncMock, patch

import httpx
import pytest
from core.infra.safe_http import (
    PinnedAsyncTransport,
    PinnedNetworkBackend,
    safe_async_request,
)

pytestmark = pytest.mark.unit


@pytest.fixture(autouse=True)
def _public_dns():
    with patch("domain.ssrf.socket.getaddrinfo", side_effect=lambda host, *args, **kwargs: _dns()):
        yield


class _FakeStream:
    def __init__(self):
        self.sent = b""
        self.response = (
            b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nContent-Type: text/plain\r\n\r\nok"
        )
        self.tls_hostname = None

    async def write(self, buffer, timeout=None):
        self.sent += buffer

    async def read(self, max_bytes, timeout=None):
        chunk, self.response = self.response, b""
        return chunk

    async def aclose(self):
        pass

    def get_extra_info(self, info):
        return None

    async def start_tls(self, ssl_context, server_hostname=None, timeout=None):
        self.tls_hostname = server_hostname
        return self


class _FakeBackend:
    def __init__(self):
        self.connected = []
        self.stream = _FakeStream()

    async def connect_tcp(self, host, port, **kwargs):
        self.connected.append((host, port, kwargs))
        return self.stream

    async def sleep(self, seconds):
        pass


def _dns(ip="93.184.216.34"):
    family = 2 if ":" not in ip else 10
    sockaddr = (ip, 443) if family == 2 else (ip, 443, 0, 0)
    return [(family, 1, 6, "", sockaddr)]


@pytest.mark.asyncio
async def test_connection_uses_pinned_ip_and_preserves_tls_sni_and_host():
    backend = _FakeBackend()
    transport = PinnedAsyncTransport(
        network_backend=PinnedNetworkBackend(backend=backend)
    )
    with patch("domain.ssrf.socket.getaddrinfo", return_value=_dns()):
        async with httpx.AsyncClient(transport=transport, trust_env=False) as client:
            response = await client.get("https://example.com/resource")

    assert response.status_code == 200
    assert backend.connected[0][:2] == ("93.184.216.34", 443)
    assert backend.stream.tls_hostname == "example.com"
    assert b"host: example.com\r\n" in backend.stream.sent.lower()


@pytest.mark.asyncio
async def test_connect_tcp_rejects_private_dns_before_connecting():
    backend = _FakeBackend()
    pinned = PinnedNetworkBackend(backend=backend)
    with patch("domain.ssrf.socket.getaddrinfo", return_value=_dns("10.0.0.1")):
        with pytest.raises(ValueError):
            await pinned.connect_tcp("example.com", 443)
    assert backend.connected == []


@pytest.mark.asyncio
async def test_redirects_relative_cross_origin_auth_and_headers():
    seen = []

    def handler(request):
        seen.append(request)
        if request.url.path == "/start":
            return httpx.Response(302, headers={"Location": "/next"})
        if request.url.path == "/next":
            return httpx.Response(302, headers={"Location": "https://other.test/final"})
        return httpx.Response(200, text="done")

    transport = httpx.MockTransport(handler)
    real_client = httpx.AsyncClient
    with patch(
        "httpx.AsyncClient",
        side_effect=lambda **kwargs: real_client(
            transport=transport,
            **{key: value for key, value in kwargs.items() if key != "transport"},
        ),
    ):
        response = await safe_async_request(
            "GET",
            "https://example.com/start",
            headers={"Authorization": "Bearer secret"},
        )

    assert response.text == "done"
    assert [str(r.url) for r in seen] == [
        "https://example.com/start",
        "https://example.com/next",
        "https://other.test/final",
    ]
    assert seen[0].headers["Authorization"] == "Bearer secret"
    assert seen[1].headers["Authorization"] == "Bearer secret"
    assert "Authorization" not in seen[2].headers


@pytest.mark.asyncio
async def test_redirect_limit_is_five():
    seen = []

    def handler(request):
        seen.append(request)
        return httpx.Response(302, headers={"Location": "/again"})

    transport = httpx.MockTransport(handler)
    real_client = httpx.AsyncClient
    with patch(
        "httpx.AsyncClient",
        side_effect=lambda **kwargs: real_client(
            transport=transport,
            **{key: value for key, value in kwargs.items() if key != "transport"},
        ),
    ):
        with pytest.raises(ValueError, match="重定向次数过多"):
            await safe_async_request("GET", "https://example.com/start")
    assert len(seen) == 6


@pytest.mark.asyncio
async def test_redirect_to_private_host_is_rejected_before_request():
    seen = []

    def handler(request):
        seen.append(request)
        return httpx.Response(302, headers={"Location": "http://169.254.169.254/latest"})

    transport = httpx.MockTransport(handler)
    real_client = httpx.AsyncClient
    with patch(
        "httpx.AsyncClient",
        side_effect=lambda **kwargs: real_client(
            transport=transport,
            **{key: value for key, value in kwargs.items() if key != "transport"},
        ),
    ):
        with pytest.raises(ValueError):
            await safe_async_request("GET", "https://example.com/start")
    assert len(seen) == 1


@pytest.mark.asyncio
async def test_missing_location_is_rejected():
    transport = httpx.MockTransport(lambda request: httpx.Response(302))
    real_client = httpx.AsyncClient
    with patch(
        "httpx.AsyncClient",
        side_effect=lambda **kwargs: real_client(
            transport=transport,
            **{key: value for key, value in kwargs.items() if key != "transport"},
        ),
    ):
        with pytest.raises(ValueError, match="重定向缺少"):
            await safe_async_request("GET", "https://example.com/start")


@pytest.mark.asyncio
async def test_cross_origin_redirect_strips_lowercase_authorization():
    seen = []

    def handler(request):
        seen.append(request)
        if request.url.host == "example.com":
            return httpx.Response(302, headers={"Location": "https://other.test/final"})
        return httpx.Response(200, text="done")

    transport = httpx.MockTransport(handler)
    real_client = httpx.AsyncClient
    with patch(
        "httpx.AsyncClient",
        side_effect=lambda **kwargs: real_client(
            transport=transport,
            **{key: value for key, value in kwargs.items() if key != "transport"},
        ),
    ):
        response = await safe_async_request(
            "GET",
            "https://example.com/start",
            headers={"authorization": "Bearer secret"},
        )

    assert response.text == "done"
    assert seen[0].headers["authorization"] == "Bearer secret"
    assert "authorization" not in seen[1].headers


def test_network_backend_sleep_delegates():
    backend = _FakeBackend()
    backend.sleep = AsyncMock()
    pinned = PinnedNetworkBackend(backend=backend)
    import asyncio

    asyncio.run(pinned.sleep(0.1))
    backend.sleep.assert_awaited_once_with(0.1)


class _ChunkStream(httpx.AsyncByteStream):
    def __init__(self, chunks):
        self._chunks = chunks

    async def __aiter__(self):
        for chunk in self._chunks:
            yield chunk

    async def aclose(self):
        pass


@pytest.mark.asyncio
async def test_max_bytes_aborts_when_content_length_exceeds_limit():
    from core.infra.safe_http import ResponseTooLargeError

    transport = httpx.MockTransport(lambda request: httpx.Response(200, content=b"x" * 200))
    real_client = httpx.AsyncClient
    with patch(
        "httpx.AsyncClient",
        side_effect=lambda **kwargs: real_client(
            transport=transport,
            **{key: value for key, value in kwargs.items() if key != "transport"},
        ),
    ):
        with pytest.raises(ResponseTooLargeError):
            await safe_async_request("GET", "https://example.com/big", max_bytes=100)


@pytest.mark.asyncio
async def test_max_bytes_aborts_during_stream_without_content_length():
    from core.infra.safe_http import ResponseTooLargeError

    transport = httpx.MockTransport(
        lambda request: httpx.Response(200, stream=_ChunkStream([b"x" * 60, b"y" * 60]))
    )
    real_client = httpx.AsyncClient
    with patch(
        "httpx.AsyncClient",
        side_effect=lambda **kwargs: real_client(
            transport=transport,
            **{key: value for key, value in kwargs.items() if key != "transport"},
        ),
    ):
        with pytest.raises(ResponseTooLargeError):
            await safe_async_request("GET", "https://example.com/big", max_bytes=100)


@pytest.mark.asyncio
async def test_max_bytes_returns_body_within_limit():
    transport = httpx.MockTransport(lambda request: httpx.Response(200, content=b"ok"))
    real_client = httpx.AsyncClient
    with patch(
        "httpx.AsyncClient",
        side_effect=lambda **kwargs: real_client(
            transport=transport,
            **{key: value for key, value in kwargs.items() if key != "transport"},
        ),
    ):
        response = await safe_async_request(
            "GET", "https://example.com/small", max_bytes=100
        )
    assert response.content == b"ok"
    assert response.status_code == 200
