"""RAG 检索链路埋点回归测试。"""

import asyncio
import json
import time
from unittest.mock import AsyncMock, MagicMock, patch

import rag.rag_advanced as rag_advanced
import rag.rag_contextual as rag_contextual
import rag.rag_embedding as rag_embedding
import rag.rag_pipeline as rag_pipeline
from prometheus_client import REGISTRY
from rag.rag_embedding import EmbeddingProvider


class _Resp:
    def __init__(self, payload: dict) -> None:
        self.payload = payload

    def __enter__(self):
        return self

    def __exit__(self, *args) -> bool:
        return False

    def read(self) -> bytes:
        return json.dumps(self.payload).encode("utf-8")


def _count(name: str, labels: dict | None = None) -> float:
    return REGISTRY.get_sample_value(name, labels or {}) or 0.0


def _sum(name: str, labels: dict | None = None) -> float:
    return REGISTRY.get_sample_value(name + "_sum", labels or {}) or 0.0


class _FakeProvider:
    async def embed_query(self, query: str) -> list[float]:
        await asyncio.sleep(0.01)
        return [0.1] * 8


class _FakeStore:
    async def embed_model_groups(self, *args, **kwargs) -> list[str]:
        await asyncio.sleep(0.01)
        return ["model-a"]

    async def search(self, *args, **kwargs) -> list[dict]:
        await asyncio.sleep(0.02)
        return [{"id": "c1", "score": 0.9, "similarity": 0.9, "text": "命中"}]


def test_search_results_records_legs():
    before = {
        "groups": _count("retrieval_leg_duration_seconds_count", {"leg": "embed_model_groups"}),
        "query": _count("retrieval_leg_duration_seconds_count", {"leg": "query_embedding"}),
        "vector": _count("retrieval_leg_duration_seconds_count", {"leg": "vector_search"}),
    }

    with patch.object(rag_pipeline, "_vector_store", _FakeStore()):
        results = asyncio.run(
            rag_pipeline._search_results(
                "测试问题",
                "user-1",
                provider=_FakeProvider(),
            )
        )

    assert len(results) == 1
    assert _count("retrieval_leg_duration_seconds_count", {"leg": "embed_model_groups"}) > before["groups"]
    assert _count("retrieval_leg_duration_seconds_count", {"leg": "query_embedding"}) > before["query"]
    assert _count("retrieval_leg_duration_seconds_count", {"leg": "vector_search"}) > before["vector"]


def test_leg_sums_close_to_total():
    legs = ("embed_model_groups", "query_embedding", "vector_search")
    before = {leg: _sum("retrieval_leg_duration_seconds", {"leg": leg}) for leg in legs}

    with patch.object(rag_pipeline, "_vector_store", _FakeStore()):
        started = time.perf_counter()
        asyncio.run(
            rag_pipeline._search_results(
                "测试问题",
                "user-1",
                provider=_FakeProvider(),
            )
        )
        total = time.perf_counter() - started

    measured = sum(
        _sum("retrieval_leg_duration_seconds", {"leg": leg}) - before[leg]
        for leg in legs
    )
    assert measured > 0
    assert abs(total - measured) < 0.05


def test_embedding_duration_recorded():
    provider = EmbeddingProvider(api_key="sk-test", model="BAAI/bge-m3", base_url="https://x/v1")
    before = _count("embedding_duration_seconds_count", {"kind": "document"})
    cache = MagicMock()
    cache.get = AsyncMock(return_value=None)
    cache.set = AsyncMock()
    with (
        patch.object(provider, "_request_batch", return_value=[[0.1] * 8]),
        patch.object(rag_embedding, "_get_cache", return_value=cache),
    ):
        asyncio.run(provider.embed(["文本"]))

    assert _count("embedding_duration_seconds_count", {"kind": "document"}) > before


def test_rerank_duration_recorded():
    before = _count("rerank_duration_seconds_count", {"status": "success"})
    cfg = {"api_key": "sk-test", "base_url": "https://example.test", "model": "rerank"}
    provider = MagicMock()
    provider.rerank = AsyncMock(return_value=[0])

    with (
        patch("repository.keys.get_rerank_config", return_value=cfg),
        patch("rag.rag_rerank.RerankProvider", return_value=provider),
    ):
        result = asyncio.run(
            rag_pipeline._rerank_results(
                "问题", [{"text": "命中"}], 1, "user-1"
            )
        )

    assert result
    assert _count("rerank_duration_seconds_count", {"status": "success"}) > before


def test_llm_chat_sync_records_metrics():
    before_req = _count("llm_requests_total", {"model": "test-model", "status": "success"})
    before_tok = _count("llm_tokens_total", {"model": "test-model", "type": "prompt"})
    payload = {
        "choices": [{"message": {"content": " 回答 "}}],
        "usage": {"prompt_tokens": 12, "completion_tokens": 5},
    }

    with patch.object(
        rag_advanced,
        "safe_request",
        return_value=_Resp(payload),
    ):
        assert (
            rag_advanced._llm_chat_sync(
                "提示词", "sk-test", model="test-model", base_url="https://x/v1"
            )
            == "回答"
        )

    assert _count("llm_requests_total", {"model": "test-model", "status": "success"}) > before_req
    assert _count("llm_tokens_total", {"model": "test-model", "type": "prompt"}) > before_tok


def test_context_prefix_llm_records_metrics():
    before = _count("llm_requests_total", {"model": "test-model", "status": "success"})
    payload = {
        "choices": [{"message": {"content": '["前缀一"]'}}],
        "usage": {"prompt_tokens": 8, "completion_tokens": 3},
    }

    with patch.object(rag_contextual, "safe_request", return_value=_Resp(payload)):
        prefixes = rag_contextual._request_prefixes(
            "提示词", "sk-test", "test-model", "https://x/v1", 1
        )

    assert prefixes == ["前缀一"]
    assert _count("llm_requests_total", {"model": "test-model", "status": "success"}) > before
