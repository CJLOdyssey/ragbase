"""通过 OpenAI 兼容的 /rerank 端点进行交叉编码器重排。

SiliconFlow（BAAI/bge-reranker-v2-m3）已实测验证：POST {base}/rerank，
请求体 {"model", "query", "documents", "top_n"} → results[{index, score}]。
"""

import asyncio
import json
import urllib.request
from typing import Any

from domain.ssrf import validate_public_url

RERANK_MODEL = "BAAI/bge-reranker-v2-m3"


class RerankProvider:
    """基于 OpenAI 兼容端点的交叉编码器重排器。"""

    def __init__(self, api_key: str, base_url: str, model: str = RERANK_MODEL):
        self.api_key = api_key
        self.base_url = base_url.rstrip("/")
        self.model = model

    async def rerank(
        self, query: str, documents: list[str], top_n: int
    ) -> list[int]:
        """返回按相关性排序的文档索引，最佳者在前。"""
        if not documents or top_n <= 0:
            return list(range(len(documents)))
        return await asyncio.to_thread(self._rerank_sync, query, documents, top_n)

    def _rerank_sync(
        self, query: str, documents: list[str], top_n: int
    ) -> list[int]:
        body = json.dumps(
            {"model": self.model, "query": query, "documents": documents, "top_n": top_n}
        ).encode("utf-8")
        url = f"{self.base_url}/rerank"
        # SSRF 防护：base_url 受用户影响——必须是公网地址。
        validate_public_url(url)
        req = urllib.request.Request(url, data=body, method="POST")
        req.add_header("Authorization", f"Bearer {self.api_key}")
        req.add_header("Content-Type", "application/json")

        with urllib.request.urlopen(req, timeout=30) as resp:  # nosec B310
            result = json.loads(resp.read().decode("utf-8"))

        ranked: list[dict[str, Any]] = result.get("results") or []
        if not ranked:
            raise RuntimeError("rerank response missing results")
        return [int(r["index"]) for r in ranked]
