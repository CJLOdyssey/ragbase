"""安全 HTTP 外呼边界：连接时 pin IP，并逐跳复检重定向。"""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterable, AsyncIterator, Iterable
from typing import Any
from urllib.parse import urljoin

import httpcore
import httpx
from domain.ssrf import resolve_public_ips, validate_public_url
from httpcore._backends.auto import AutoBackend

_REDIRECT_STATUSES = {301, 302, 303, 307, 308}
MAX_REDIRECTS = 5


class ResponseTooLargeError(ValueError):
    """下载响应体超过允许的最大字节数。"""


class PinnedNetworkBackend(httpcore.AsyncNetworkBackend):
    """在每次真实 TCP 连接前解析并校验，再连接已校验 IP 字面量。"""

    def __init__(self, backend: httpcore.AsyncNetworkBackend | None = None) -> None:
        self._backend = backend or AutoBackend()

    async def connect_tcp(
        self,
        host: str,
        port: int,
        timeout: float | None = None,
        local_address: str | None = None,
        socket_options: Any = None,
    ) -> httpcore.AsyncNetworkStream:
        addresses = await asyncio.to_thread(resolve_public_ips, host)
        return await self._backend.connect_tcp(
            str(addresses[0]),
            port,
            timeout=timeout,
            local_address=local_address,
            socket_options=socket_options,
        )

    async def sleep(self, seconds: float) -> None:
        await self._backend.sleep(seconds)


def _as_async_iterable(
    stream: Iterable[bytes] | AsyncIterable[bytes],
) -> AsyncIterable[bytes]:
    """把 httpcore 的响应流统一成异步可迭代。

    异步连接池返回的本身就是异步流；同步流（类型上可能出现）包一层异步生成器。
    """
    if isinstance(stream, AsyncIterable):
        return stream

    async def _gen() -> AsyncIterator[bytes]:
        for chunk in stream:
            yield chunk

    return _gen()


class _HTTPCoreByteStream(httpx.AsyncByteStream):
    def __init__(self, stream: AsyncIterable[bytes]) -> None:
        self._stream = stream

    async def __aiter__(self) -> AsyncIterator[bytes]:
        async for chunk in self._stream:
            yield chunk

    async def aclose(self) -> None:
        close = getattr(self._stream, "aclose", None)
        if close is not None:
            await close()


class PinnedAsyncTransport(httpx.AsyncBaseTransport):
    """httpx 与 httpcore.AsyncConnectionPool 之间的薄适配层。"""

    def __init__(self, network_backend: httpcore.AsyncNetworkBackend | None = None) -> None:
        self._pool = httpcore.AsyncConnectionPool(
            network_backend=network_backend or PinnedNetworkBackend(),
        )

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        core_request = httpcore.Request(
            method=request.method.encode("ascii"),
            url=httpcore.URL(
                scheme=request.url.scheme.encode("ascii"),
                host=request.url.host.encode("ascii"),
                port=request.url.port,
                target=request.url.raw_path,
            ),
            headers=list(request.headers.multi_items()),
            content=await request.aread(),
            extensions={
                key: value
                for key, value in request.extensions.items()
                if key in {"timeout", "sni_hostname"}
            },
        )
        response = await self._pool.handle_async_request(core_request)
        return httpx.Response(
            status_code=response.status,
            headers=list(response.headers),
            stream=_HTTPCoreByteStream(_as_async_iterable(response.stream)),
            extensions=dict(response.extensions),
        )

    async def aclose(self) -> None:
        await self._pool.aclose()


def _origin(url: httpx.URL) -> tuple[str, str, int]:
    return (url.scheme.lower(), url.host.lower(), url.port or (443 if url.scheme == "https" else 80))


async def safe_async_request(
    method: str,
    url: str,
    *,
    headers: dict[str, str] | None = None,
    content: bytes | None = None,
    json: Any = None,
    timeout: float | httpx.Timeout = 30.0,
    max_redirects: int = MAX_REDIRECTS,
    max_bytes: int | None = None,
) -> httpx.Response:
    """发起安全请求，最多跟随 ``max_redirects`` 跳且每跳重新校验。

    ``max_bytes`` 非空时流式读取响应体并在超限时立即中止，避免把超大响应
    整包读进内存后再做大小校验。
    """
    current_method = method.upper()
    current_url = url
    current_headers = dict(headers or {})
    current_content = content
    current_json = json
    original_origin: tuple[str, str, int] | None = None

    async with httpx.AsyncClient(
        transport=PinnedAsyncTransport(),
        trust_env=False,
        follow_redirects=False,
        timeout=timeout,
    ) as client:
        for _ in range(max_redirects + 1):
            validate_public_url(current_url)
            parsed = httpx.URL(current_url)
            if original_origin is None:
                original_origin = _origin(parsed)
            elif _origin(parsed) != original_origin:
                current_headers = {
                    name: value
                    for name, value in current_headers.items()
                    if name.lower() != "authorization"
                }

            if max_bytes is None:
                response = await client.request(
                    current_method,
                    current_url,
                    headers=current_headers,
                    content=current_content,
                    json=current_json,
                )
            else:
                request = client.build_request(
                    current_method,
                    current_url,
                    headers=current_headers,
                    content=current_content,
                    json=current_json,
                )
                response = await client.send(request, stream=True)
            if response.status_code not in _REDIRECT_STATUSES:
                if max_bytes is None:
                    response.raise_for_status()
                    return response
                try:
                    if response.status_code >= 400:
                        # 错误响应同样不整包读入内存，直接抛出状态码异常。
                        response.raise_for_status()
                    declared = response.headers.get("content-length", "").strip()
                    if declared.isdigit() and int(declared) > max_bytes:
                        raise ResponseTooLargeError("文件超过大小限制")
                    chunks: list[bytes] = []
                    total = 0
                    async for chunk in response.aiter_bytes():
                        total += len(chunk)
                        if total > max_bytes:
                            raise ResponseTooLargeError("文件超过大小限制")
                        chunks.append(chunk)
                    headers = dict(response.headers)
                    headers.pop("content-encoding", None)
                    headers.pop("content-length", None)
                    return httpx.Response(
                        status_code=response.status_code,
                        headers=headers,
                        content=b"".join(chunks),
                        request=response.request,
                    )
                finally:
                    await response.aclose()

            location = response.headers.get("location")
            await response.aclose()
            if not location:
                raise ValueError("重定向缺少目标地址")
            current_url = str(httpx.URL(urljoin(current_url, location)))
            if response.status_code == 303 or (
                response.status_code in (301, 302) and current_method in ("POST", "PUT", "PATCH", "DELETE")
            ):
                current_method = "GET"
                current_content = None
                current_json = None
                entity_headers = {"content-length", "content-type", "transfer-encoding"}
                current_headers = {
                    name: value
                    for name, value in current_headers.items()
                    if name.lower() not in entity_headers
                }
    raise _redirect_error()


def _redirect_error() -> ValueError:
    return ValueError("重定向次数过多")


def safe_request(
    method: str,
    url: str,
    *,
    headers: dict[str, str] | None = None,
    content: bytes | None = None,
    json: Any = None,
    timeout: float | httpx.Timeout = 30.0,
    max_redirects: int = MAX_REDIRECTS,
) -> httpx.Response:
    """供现有线程池内同步调用使用的适配函数。"""
    return asyncio.run(
        safe_async_request(
            method,
            url,
            headers=headers,
            content=content,
            json=json,
            timeout=timeout,
            max_redirects=max_redirects,
        )
    )
