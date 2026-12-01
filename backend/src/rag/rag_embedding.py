"""RAG 流水线的嵌入提供方（DashScope / OpenAI 兼容）。"""

import asyncio
import json
import os
import urllib.request
from typing import Any

from core.infra.logging_config import get_logger
from domain.ssrf import validate_public_url

logger = get_logger(__name__)

# No default: an unset EMBEDDING_MODEL means embedding is not configured and
# must fail loudly at call time — never silently assume a provider.
EMBEDDING_MODEL = os.environ.get("EMBEDDING_MODEL")
EMBEDDING_DIM = 1024  # text-embedding-v3 output dimension
DASHSCOPE_EMBEDDING_URL = (
    "https://dashscope.aliyuncs.com/api/v1/services/embeddings/text-embedding/text-embedding"
)


class EmbeddingProvider:
    """通过 HTTP API 进行嵌入——DashScope 原生协议或任意 OpenAI 兼容端点。

    ``base_url=None`` 使用旧版 DashScope 协议（原生请求结构）。
    设置了 ``base_url``（如 https://api.siliconflow.cn/v1）时使用 OpenAI 兼容协议：
    POST {base_url}/embeddings，请求体为 {"model", "input": [...]}。
    """

    def __init__(
        self,
        api_key: str,
        model: str | None = None,
        base_url: str | None = None,
    ):
        self.api_key = api_key
        self.model = model
        self.base_url = base_url

    async def embed(
        self, texts: list[str], kind: str = "document"
    ) -> list[list[float]]:
        """批量嵌入文本列表，每个文本返回一个向量。

        任何失败都会抛出 RuntimeError——调用方必须处理；零向量回退会悄悄用
        伪造的嵌入污染向量库。
        """
        if not self.api_key:
            raise RuntimeError(
                "RAG embedding unavailable: no API key configured"
            )
        return await asyncio.to_thread(self._embed_sync, texts)

        return [vectors[text] for text in texts]

    def _embed_batch_with_retry(self, texts: list[str], kind: str) -> list[list[float]]:
        """在线程池中执行单批请求，瞬时故障按指数退避重试。"""
        last_error: Exception | None = None
        for attempt in range(MAX_RETRIES + 1):
            # 每次真正发起外呼都计数，失败也计入，便于观察重试放大
            embedding_calls_total.labels(kind=kind).inc()
            started = time.perf_counter()
            try:
                return self._request_batch(texts)
            except Exception as exc:  # noqa: BLE001
                last_error = exc
                if attempt >= MAX_RETRIES:
                    break
                delay = RETRY_BASE_SECONDS * (2**attempt)
                logger.warning(
                    "embedding batch failed (attempt %d/%d): %s — retry in %.1fs",
                    attempt + 1,
                    MAX_RETRIES + 1,
                    exc,
                    delay,
                )
                time.sleep(delay)
            finally:
                embedding_duration_seconds.labels(kind=kind).observe(
                    time.perf_counter() - started
                )
        embedding_failures_total.labels(kind=kind).inc()
        raise RuntimeError(f"embedding request failed: {last_error}") from last_error

    def _request_batch(self, texts: list[str]) -> list[list[float]]:
        """发送单批嵌入请求并解析向量。"""
        if not self.model:
            raise RuntimeError(
                "RAG embedding unavailable: EMBEDDING_MODEL not configured"
            )
        if self.base_url:
            url = f"{self.base_url.rstrip('/')}/embeddings"
            # SSRF guard: custom base_url is user-influenced — must be public.
            validate_public_url(url)
            body: dict[str, Any] = {"model": self.model, "input": texts}
            response_key = "data"
        else:
            url = DASHSCOPE_EMBEDDING_URL
            body = {
                "model": self.model,
                "input": {"texts": texts},
                "parameters": {"text_type": "document"},
            }
            response_key = "output.embeddings"

        payload = json.dumps(body).encode("utf-8")
        req = urllib.request.Request(url, data=payload, method="POST")
        req.add_header("Authorization", f"Bearer {self.api_key}")
        req.add_header("Content-Type", "application/json")

        with urllib.request.urlopen(req, timeout=30) as resp:  # nosec B310
            result = json.loads(resp.read().decode("utf-8"))

        if response_key == "data":
            embeddings = result.get("data") or []
            if not embeddings or "embedding" not in embeddings[0]:
                raise RuntimeError("embedding response missing embeddings")
            return [e["embedding"] for e in embeddings]

        if result.get("output") and result["output"].get("embeddings"):
            return [e["embedding"] for e in result["output"]["embeddings"]]
        raise RuntimeError("DashScope embedding response missing embeddings")

    async def embed_query(self, query: str) -> list[float]:
        """嵌入单个查询字符串，返回一个向量。"""
        embeddings = await self.embed([query], kind="query")
        return embeddings[0]
