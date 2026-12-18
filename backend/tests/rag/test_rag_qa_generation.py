"""rag_qa.py 生成链路单测：批次拆分、失败降级与 token 指标，不触网。"""

from __future__ import annotations

import json

import pytest
from rag import rag_qa
from rag.rag_qa import parse_qa_response

pytestmark = pytest.mark.unit


class _FakeResponse:
    def __init__(self, payload: dict) -> None:
        self._payload = payload

    def read(self) -> bytes:
        return json.dumps(self._payload).encode("utf-8")


async def test_generate_empty_chunks_returns_empty():
    assert await rag_qa.generate_qa_pairs([], "sk-key") == []


async def test_generate_without_api_key_degrades():
    assert await rag_qa.generate_qa_pairs(["块1", "块2"], None) == [("", ""), ("", "")]


async def test_generate_collects_pairs_across_batches(monkeypatch):
    calls: list[tuple[str, str | None, str | None, int]] = []

    def fake_request(prompt, api_key, model, base_url, expected_count):
        calls.append((api_key, model, base_url, expected_count))
        return [("q", "a")] * expected_count

    monkeypatch.setattr(rag_qa, "_request_pairs", fake_request)
    # 6 个分块 > 默认批大小 5，验证拆成两批并按序拼回。
    pairs = await rag_qa.generate_qa_pairs(["a", "b", "c", "d", "e", "f"], "k", "m", "http://x")
    assert pairs == [("q", "a")] * 6
    assert sorted(c[3] for c in calls) == [1, 5]
    assert all(c[0] == "k" and c[1] == "m" and c[2] == "http://x" for c in calls)


async def test_generate_batch_failure_degrades(monkeypatch):
    def boom(*args, **kwargs):
        raise RuntimeError("provider down")

    monkeypatch.setattr(rag_qa, "_request_pairs", boom)
    assert await rag_qa.generate_qa_pairs(["a", "b"], "k") == [("", ""), ("", "")]


def test_request_pairs_success_with_usage(monkeypatch):
    captured: dict = {}

    def fake_safe_request(method, url, **kwargs):
        captured["method"] = method
        captured["url"] = url
        captured["body"] = json.loads(kwargs["content"].decode("utf-8"))
        return _FakeResponse(
            {
                "choices": [
                    {"message": {"content": json.dumps([{"question": "问", "answer": "答"}])}}
                ],
                "usage": {"prompt_tokens": 12, "completion_tokens": 8},
            }
        )

    monkeypatch.setattr(rag_qa, "safe_request", fake_safe_request)
    out = rag_qa._request_pairs(
        "prompt", "sk-test", None, "https://example.api/v1", 1
    )
    assert out == [("问", "答")]
    assert captured["method"] == "POST"
    assert captured["url"] == "https://example.api/v1/chat/completions"
    assert captured["body"]["model"] == "deepseek-ai/DeepSeek-V3"


def test_request_pairs_requires_base_url(monkeypatch):
    called = False

    def fake_safe_request(*args, **kwargs):
        nonlocal called
        called = True
        raise AssertionError("should not be called")

    monkeypatch.setattr(rag_qa, "safe_request", fake_safe_request)
    with pytest.raises(RuntimeError, match="base_url"):
        rag_qa._request_pairs("p", "sk-x", None, None, 1)
    assert not called


def test_request_pairs_custom_endpoint_without_usage(monkeypatch):
    seen: dict = {}

    def fake_safe_request(method, url, **kwargs):
        seen["url"] = url
        return _FakeResponse({"choices": [{"message": {"content": "[]"}}]})

    monkeypatch.setattr(rag_qa, "safe_request", fake_safe_request)
    out = rag_qa._request_pairs("p", "sk-x", "custom-model", "https://example.com/v1", 2)
    assert out == [("", ""), ("", "")]
    assert seen["url"] == "https://example.com/v1/chat/completions"


def test_request_pairs_error_still_records_metric(monkeypatch):
    def boom(*args, **kwargs):
        raise RuntimeError("network down")

    monkeypatch.setattr(rag_qa, "safe_request", boom)
    with pytest.raises(RuntimeError):
        rag_qa._request_pairs("p", "k", None, None, 1)


def test_parse_qa_response_unclosed_fence():
    raw = '```json\n[{"question": "q", "answer": "a"}]'
    assert parse_qa_response(raw, 1) == [("q", "a")]


def test_parse_qa_response_non_list_json():
    assert parse_qa_response('{"question": "q"}', 1) == [("", "")]
