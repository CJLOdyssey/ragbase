"""embedding_calls_total 埋点测试。

计数器是进程级全局，xdist 下各 worker 独立进程，因此一律取改动前后差值，
不写死绝对值。按「每次真实外呼」计数：分批后一批算一次，重试每试一次算一次。
"""

import asyncio
from unittest.mock import patch

import pytest
import rag.rag_embedding as rag_embedding
from prometheus_client import REGISTRY
from rag.rag_embedding import EmbeddingProvider


class _NullCache:
    async def get(self, name: str):
        return None

    async def set(self, name: str, value, ttl_seconds: int = 0) -> None:
        return None


@pytest.fixture(autouse=True)
def _no_redis():
    with patch.object(rag_embedding, "_get_cache", return_value=_NullCache()):
        yield


def _count(kind: str) -> float:
    value = REGISTRY.get_sample_value("embedding_calls_total", {"kind": kind})
    return value or 0.0


class TestEmbeddingCallsMetric:
    def test_embed_counts_document_once(self):
        p = EmbeddingProvider(api_key="sk-test", model="BAAI/bge-m3", base_url="https://x/v1")
        before = _count("document")
        with patch.object(p, "_request_batch", return_value=[[0.1] * 8, [0.2] * 8]):
            asyncio.run(p.embed(["a", "b"]))
        assert _count("document") - before == 1

    def test_embed_query_counts_query_once(self):
        p = EmbeddingProvider(api_key="sk-test", model="BAAI/bge-m3", base_url="https://x/v1")
        query_before = _count("query")
        doc_before = _count("document")
        with patch.object(p, "_request_batch", return_value=[[0.1] * 8]):
            asyncio.run(p.embed_query("测试问题"))
        assert _count("query") - query_before == 1
        assert _count("document") - doc_before == 0

    def test_embed_batches_counted_per_batch(self):
        p = EmbeddingProvider(api_key="sk-test", model="BAAI/bge-m3", base_url="https://x/v1")
        before = _count("document")
        texts = [f"批{i}" for i in range(70)]
        with patch.object(
            p, "_request_batch", side_effect=lambda batch: [[0.1] * 8 for _ in batch]
        ):
            asyncio.run(p.embed(texts))
        assert _count("document") - before == 3

    def test_failed_call_still_counted(self):
        p = EmbeddingProvider(api_key="sk-test", model="BAAI/bge-m3", base_url="https://x/v1")
        before = _count("document")
        with patch.object(rag_embedding, "MAX_RETRIES", 0), patch.object(
            p, "_request_batch", side_effect=RuntimeError("boom")
        ):
            with pytest.raises(RuntimeError):
                asyncio.run(p.embed(["a"]))
        assert _count("document") - before == 1

    def test_retry_counted_per_attempt(self):
        p = EmbeddingProvider(api_key="sk-test", model="BAAI/bge-m3", base_url="https://x/v1")
        before = _count("document")
        with patch.object(rag_embedding, "RETRY_BASE_SECONDS", 0), patch.object(
            rag_embedding, "MAX_RETRIES", 2
        ), patch.object(
            p, "_request_batch", side_effect=[RuntimeError("500"), RuntimeError("500"), [[0.1] * 8]]
        ):
            asyncio.run(p.embed(["a"]))
        assert _count("document") - before == 3

    def test_missing_api_key_not_counted(self):
        p = EmbeddingProvider(api_key="")
        before = _count("document")
        with pytest.raises(RuntimeError):
            asyncio.run(p.embed(["a"]))
        assert _count("document") - before == 0
