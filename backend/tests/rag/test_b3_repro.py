"""B3 复现：并发请求必须各用各的 embedding 模型（CHG-20261130-04）。

离线运行：不连数据库、不调用外部模型。只替换「密钥解析」与「HTTP 外呼」，
检索编排（`retrieve_sources` → `_search_results`）与 router 入口都是真实代码。

优化前该用例不可能通过：`get_embedding_config()` 不接受 `user_id`，
provider 只能来自进程级全局 `_embedding_provider`；两个请求交错时后写入者
覆盖前者，先恢复的请求会用自己的 key 配对方的 model。
"""

import asyncio
from typing import Any

import pytest

from rag import rag_pipeline

MODEL_A = "model-a-1024"
MODEL_B = "model-b-1024"

# 两个用户的密钥与模型必须不同，否则「串号」看不出来。
CONFIGS: dict[str, dict[str, str]] = {
    "user-a": {
        "api_key": "sk-a",
        "base_url": "https://a.example/v1",
        "model": MODEL_A,
    },
    "user-b": {
        "api_key": "sk-b",
        "base_url": "https://b.example/v1",
        "model": MODEL_B,
    },
}

# api_key → 唯一合法的 model
_EXPECTED = {"sk-a": MODEL_A, "sk-b": MODEL_B}


class _Store:
    """只有一个嵌入组、且不返回命中的假向量库。"""

    def __init__(self) -> None:
        self.searches: list[str] = []

    async def embed_model_groups(self, user_id: str, **_kwargs: Any) -> list[str | None]:
        return [None]

    async def search(
        self, vector: list[float], **_kwargs: Any
    ) -> list[dict[str, Any]]:
        self.searches.append(_kwargs.get("user_id", ""))
        return []

    async def add(self, chunks: Any, user_id: str = "anonymous") -> None:
        self.searches.append(user_id)


def _install(monkeypatch: pytest.MonkeyPatch) -> list[tuple[str, str, str]]:
    """装好假 provider / 假密钥解析 / 假向量库，返回编码记录。"""
    records: list[tuple[str, str, str]] = []

    class _Recorder:
        def __init__(
            self, *, api_key: str, model: str, base_url: str | None = None
        ) -> None:
            self.api_key = api_key
            self.model = model
            self.base_url = base_url

        async def embed_query(self, text: str) -> list[float]:
            # 先让出事件循环，模拟真实 HTTP 外呼的挂起窗口
            await asyncio.sleep(0)
            records.append((self.api_key, self.model, text))
            return [0.0] * 8

        async def embed(
            self, texts: list[str], kind: str = "document"
        ) -> list[list[float]]:
            await asyncio.sleep(0)
            records.append((self.api_key, self.model, f"<batch:{len(texts)}>"))
            return [[0.0] * 8 for _ in texts]

    async def _fake_config(
        user_id: str, preferred_model: str | None = None
    ) -> dict[str, str] | None:
        return CONFIGS.get(user_id)

    monkeypatch.setattr(rag_pipeline, "EmbeddingProvider", _Recorder)
    monkeypatch.setattr("repository.keys.get_embedding_config", _fake_config)
    monkeypatch.setattr(rag_pipeline, "_vector_store", _Store())
    return records


def _mismatches(records: list[tuple[str, str, str]]) -> list[tuple[str, str, str]]:
    """返回「用了不属于自己模型」的记录。"""
    return [r for r in records if _EXPECTED.get(r[0]) != r[1]]


def _report(records: list[tuple[str, str, str]]) -> None:
    for api_key, model, _text in records:
        expected = _EXPECTED.get(api_key, "?")
        print(f"[B3 复现] {api_key} 期望 {expected} → 实际 {model}")
    bad = _mismatches(records)
    print(f"[B3 复现] 归属错误 {len(bad)}/{len(records)}")


def test_b3_concurrent_retrieval_keeps_own_model(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """编排层：同一时刻两个用户检索，各自用各自的模型编码。"""
    records = _install(monkeypatch)

    async def _both() -> Any:
        return await asyncio.gather(
            rag_pipeline.retrieve_sources(
                query="同一个问题", user_id="user-a", top_k=5
            ),
            rag_pipeline.retrieve_sources(
                query="同一个问题", user_id="user-b", top_k=5
            ),
        )

    asyncio.run(_both())

    assert records, "两个请求都应触发一次查询嵌入"
    _report(records)
    assert _mismatches(records) == [], "查询被错误用户的模型编码"


def test_b3_router_concurrent_requests_keep_own_model(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """router 边界：检索工作台并发两个用户，不互相覆盖 provider。"""
    records = _install(monkeypatch)

    from routers import rag_test

    class _Req:
        def __init__(self, user_id: str) -> None:
            self.user_id = user_id

    monkeypatch.setattr(rag_test, "get_user_id", lambda req: req.user_id)
    payload = rag_test.RetrievalTestIn(query="同一个问题")

    async def _both() -> Any:
        return await asyncio.gather(
            rag_test.test_retrieval(payload, _Req("user-a")),
            rag_test.test_retrieval(payload, _Req("user-b")),
        )

    out_a, out_b = asyncio.run(_both())

    assert out_a.embedding_configured is True
    assert out_b.embedding_configured is True
    assert out_a.hit_count == 0 and out_b.hit_count == 0
    _report(records)
    assert _mismatches(records) == []


def test_b3_user_without_config_degrades_instead_of_borrowing(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """无嵌入配置的用户返回空结果，不会借用库中最早的那把 key。"""
    records = _install(monkeypatch)

    out = asyncio.run(
        rag_pipeline.retrieve_sources(query="q", user_id="user-c", top_k=5)
    )

    assert out == []
    assert records == []
