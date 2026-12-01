"""B2 复现：advanced 子查询串行 vs 并行（CHG-20261130-02）。

优化前的串行基线按提交 6fdf373 的 `retrieve_with_advanced_strategies` 原结构
在测试内复刻（`_serial_reference`），因为优化后同一函数已不再提供串行路径。
"""

import asyncio
import time
from typing import Any

import rag.rag_advanced as adv

UNITS = ["q1", "q2", "q3", "q4", "q5"]
HYDE = "hyde-answer"
SLEEP = 0.3


def _fake_results(text: str, score: float = 1.0) -> list[dict[str, Any]]:
    return [{"id": f"{text}-0", "score": score, "text": text}]


async def _serial_reference(search_fn: Any, use_hyde: bool = True) -> float:
    """按优化前结构复刻：HyDE 单独一次，再逐个 await 子查询。"""
    texts = ([] if not use_hyde else [HYDE]) + UNITS
    began = time.perf_counter()
    for text in texts:
        await search_fn(text)
    return time.perf_counter() - began


def test_b2_serial_baseline_reference():
    calls = {"search": 0, "rerank": 0}

    async def search_fn(text: str, **_kwargs: Any) -> list[dict[str, Any]]:
        calls["search"] += 1
        await asyncio.sleep(SLEEP)
        calls["rerank"] += 1
        return _fake_results(text)

    elapsed = asyncio.run(_serial_reference(search_fn))
    print(
        f"[B2 复现] 串行检索 {calls['search']} 次，总耗时 {elapsed:.2f}s"
        f"（单次 {SLEEP}s），rerank {calls['rerank']} 次"
    )
    assert calls["search"] == len(UNITS) + 1
    assert calls["rerank"] == len(UNITS) + 1
    assert elapsed >= SLEEP * len(UNITS)


def _patch_llm(monkeypatch) -> None:
    async def fake_decompose(*_args: Any, **_kwargs: Any) -> list[str]:
        return list(UNITS)

    async def fake_hyde(*_args: Any, **_kwargs: Any) -> str:
        return HYDE

    monkeypatch.setattr(adv, "decompose_query", fake_decompose)
    monkeypatch.setattr(adv, "generate_hyde", fake_hyde)


def test_b2_parallel_and_batch_and_single_rerank(monkeypatch):
    _patch_llm(monkeypatch)
    state = {"active": 0, "peak": 0, "search": 0, "embed_batches": []}
    rerank_calls: list[tuple[int, int]] = []

    async def search_fn(text: str, **kwargs: Any) -> list[dict[str, Any]]:
        state["search"] += 1
        state["active"] += 1
        state["peak"] = max(state["peak"], state["active"])
        try:
            await asyncio.sleep(SLEEP)
            assert kwargs.get("query_embedding") == [float(len(text))]
            return _fake_results(text, float(len(text)))
        finally:
            state["active"] -= 1

    async def embed_fn(texts: list[str]) -> list[list[float]]:
        state["embed_batches"].append(list(texts))
        return [[float(len(t))] for t in texts]

    async def rerank_fn(_q: str, candidates: list[dict[str, Any]], limit: int):
        rerank_calls.append((len(candidates), limit))
        return candidates[:limit]

    began = time.perf_counter()
    results = asyncio.run(
        adv.retrieve_with_advanced_strategies(
            query="原问题",
            search_fn=search_fn,
            api_key="k",
            embed_fn=embed_fn,
            rerank_fn=rerank_fn,
            final_top_k=3,
            top_k=3,
        )
    )
    elapsed = time.perf_counter() - began

    print(
        f"[B2 复现] 并行检索 {state['search']} 次，总耗时 {elapsed:.2f}s，"
        f"嵌入 {len(state['embed_batches'])} 次，rerank {len(rerank_calls)} 次，"
        f"并发峰值 {state['peak']}"
    )
    assert state["search"] == len(UNITS) + 1
    assert state["peak"] == len(UNITS) + 1
    assert elapsed < SLEEP * 2
    assert len(state["embed_batches"]) == 1
    assert state["embed_batches"][0] == [HYDE, *UNITS]
    assert rerank_calls == [(len(UNITS) + 1, 3)]
    assert len(results) == 3


def test_b2_single_route_failure_isolated(monkeypatch):
    _patch_llm(monkeypatch)

    async def search_fn(text: str, **_kwargs: Any) -> list[dict[str, Any]]:
        await asyncio.sleep(0)
        if text == "q3":
            raise RuntimeError("route down")
        return _fake_results(text)

    results = asyncio.run(
        adv.retrieve_with_advanced_strategies(
            query="原问题", search_fn=search_fn, api_key="k", top_k=10
        )
    )
    assert len(results) == len(UNITS) + 1 - 1


def test_search_results_uses_supplied_embedding(monkeypatch):
    import rag.rag_pipeline as pipe

    class _Store:
        def __init__(self) -> None:
            self.vector: list[float] | None = None

        async def embed_model_groups(self, *_args: Any, **_kwargs: Any):
            return ["BAAI/bge-m3"]

        async def search(self, embedding: list[float], **_kwargs: Any):
            self.vector = embedding
            return [{"text": "t", "score": 1.0, "similarity": 0.9}]

    class _Provider:
        async def embed_query(self, _query: str) -> list[float]:
            raise AssertionError("supplied vector must skip query embedding")

    store = _Store()
    monkeypatch.setattr(pipe, "_vector_store", store)

    out = asyncio.run(
        pipe._search_results(
            query="q",
            user_id="u1",
            query_embedding=[0.5, 0.25],
            provider=_Provider(),
        )
    )
    assert store.vector == [0.5, 0.25]
    assert len(out) == 1


def test_rerank_calls_metric_increments(monkeypatch):
    import rag.rag_pipeline as pipe
    from prometheus_client import REGISTRY

    class _Provider:
        def __init__(self, **_kwargs: Any) -> None:
            pass

        async def rerank(self, _q: str, documents: list[str], top_n: int):
            return list(range(min(top_n, len(documents))))

    async def fake_config(user_id: str):
        return {"api_key": "k", "base_url": "https://example.com/v1", "model": "m"}

    monkeypatch.setattr("repository.keys.get_rerank_config", fake_config)
    monkeypatch.setattr("rag.rag_rerank.RerankProvider", _Provider)

    def _value(status: str) -> float:
        got = REGISTRY.get_sample_value("rerank_calls_total", {"status": status})
        return got or 0.0

    before = _value("success")
    docs = [{"text": f"t{i}", "score": 1.0} for i in range(4)]
    out = asyncio.run(pipe._rerank_results("q", docs, 2, "u1"))
    assert len(out) == 2
    assert _value("success") - before == 1


def test_b2_without_optional_hooks_keeps_per_route_semantics(monkeypatch):
    _patch_llm(monkeypatch)
    seen: list[bool] = []

    async def search_fn(text: str, **kwargs: Any) -> list[dict[str, Any]]:
        seen.append("query_embedding" in kwargs)
        await asyncio.sleep(0)
        return _fake_results(text)

    asyncio.run(
        adv.retrieve_with_advanced_strategies(
            query="原问题", search_fn=search_fn, api_key="k", top_k=5
        )
    )
    assert seen == [False] * (len(UNITS) + 1)
