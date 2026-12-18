"""增强链路回归测试：覆盖复核确认的逻辑漏洞修复。

对应漏洞：
1. 混合 PDF 部分 OCR 失败被静默吞掉；
2. QA/上下文前缀部分批次失败仍静默成功；
3. QA + 上下文前缀同时开启时 original_text 被覆盖；
4. 带水印/页眉的扫描页被误判为可用文本层而跳过 OCR；
5. 显式开启 PDF 增强解析却跳过有文本层页面（force_ocr）；
6. OCR 缓存未按用户隔离；
7. 同一 fitz.Document 并发渲染的线程安全风险。
"""

import base64
import json
import threading
import time
from pathlib import Path
from types import SimpleNamespace

import fitz
import httpx
import pytest
import rag.rag_advanced as rag_advanced
import rag.rag_contextual as contextual
import rag.rag_ocr as rag_ocr
import rag.rag_qa as rag_qa
from rag.rag_contextual import apply_context_prefixes

# 1x1 白色 PNG，用于构造“整页图片 + 少量文本（水印）”的页面
_PNG_1X1 = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
)
_CFG = {"api_key": "k", "base_url": "https://x/v1", "model": "test-ocr"}


def _text_page_pdf(path: Path) -> None:
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text(
        (72, 72), "This page has a normal text layer with more than twenty characters."
    )
    doc.save(path)
    doc.close()


def _mixed_pdf(path: Path) -> None:
    """第 1 页正常文本层，第 2 页空白（待 OCR）。"""
    doc = fitz.open()
    p1 = doc.new_page()
    p1.insert_text(
        (72, 72), "This page has a normal text layer with more than twenty characters."
    )
    doc.new_page()
    doc.save(path)
    doc.close()


def _watermark_pdf(path: Path) -> None:
    """整页图片 + 20 字符以上水印文本：实质是扫描页，必须走 OCR。"""
    doc = fitz.open()
    page = doc.new_page()
    page.insert_image(page.rect, stream=_PNG_1X1)
    page.insert_text(
        (72, 720), "Confidential internal use only - watermark footer text"
    )
    doc.save(path)
    doc.close()


def _patch_ocr_env(monkeypatch, *, ocr_fn=None, cache=None):
    async def fake_resolve(_user_id: str):
        return dict(_CFG)

    async def fake_cache_get(_h, _m, indexes):
        store = cache if cache is not None else {}
        return {i: store[i] for i in indexes if i in store}

    async def fake_cache_save(_h, _m, texts):
        if cache is not None:
            cache.update(texts)

    monkeypatch.setattr(rag_ocr, "resolve_ocr_config", fake_resolve)
    monkeypatch.setattr(rag_ocr, "_cache_get", fake_cache_get)
    monkeypatch.setattr(rag_ocr, "_cache_save", fake_cache_save)
    if ocr_fn is not None:
        monkeypatch.setattr(rag_ocr, "ocr_page", ocr_fn)
    monkeypatch.setattr(rag_ocr, "_MAX_RETRIES", 0)


@pytest.mark.asyncio
async def test_mixed_pdf_raises_when_any_ocr_page_fails(tmp_path, monkeypatch):
    """漏洞 1：第 2 页 OCR 失败时不能只返回第 1 页文本并假装成功。"""
    pdf = tmp_path / "mixed.pdf"
    _mixed_pdf(pdf)

    async def failing_ocr(_cfg, _png, page_index):
        raise RuntimeError("upstream 502")

    _patch_ocr_env(monkeypatch, ocr_fn=failing_ocr)
    with pytest.raises(RuntimeError, match="第 2 页"):
        await rag_ocr.ocr_pdf(str(pdf), "u1")


@pytest.mark.asyncio
async def test_watermark_page_still_runs_ocr(tmp_path, monkeypatch):
    """漏洞 4：整页图片 + 水印文本的扫描页仍应 OCR，而不是只返回水印。"""
    pdf = tmp_path / "watermark.pdf"
    _watermark_pdf(pdf)
    calls: list[int] = []

    async def fake_ocr(_cfg, _png, page_index):
        calls.append(page_index)
        return "OCR 识别出的正文内容"

    _patch_ocr_env(monkeypatch, ocr_fn=fake_ocr)
    text = await rag_ocr.ocr_pdf(str(pdf), "u1")
    assert calls == [0]
    assert "OCR 识别出的正文内容" in text


@pytest.mark.asyncio
async def test_force_ocr_uses_ocr_even_with_text_layer(tmp_path, monkeypatch):
    """漏洞 5：显式增强解析（force_ocr）应对有文本层页面也走 OCR。"""
    pdf = tmp_path / "text.pdf"
    _text_page_pdf(pdf)
    calls: list[int] = []

    async def fake_ocr(_cfg, _png, page_index):
        calls.append(page_index)
        return "增强 OCR 文本"

    _patch_ocr_env(monkeypatch, ocr_fn=fake_ocr)
    text = await rag_ocr.ocr_pdf(str(pdf), "u1", force_ocr=True)
    assert calls == [0]
    assert "增强 OCR 文本" in text


@pytest.mark.asyncio
async def test_ocr_cache_scoped_by_user(tmp_path, monkeypatch):
    """漏洞 6：同一文件不同用户不得共享页级 OCR 缓存键。"""
    pdf = tmp_path / "text.pdf"
    _watermark_pdf(pdf)
    seen_hashes: list[str] = []

    async def fake_get(file_hash, _model, indexes):
        seen_hashes.append(file_hash)
        return {}

    async def fake_save(_h, _m, _texts):
        return None

    async def fake_ocr(_cfg, _png, _idx):
        return "识别文本"

    _patch_ocr_env(monkeypatch, ocr_fn=fake_ocr)
    monkeypatch.setattr(rag_ocr, "_cache_get", fake_get)
    monkeypatch.setattr(rag_ocr, "_cache_save", fake_save)
    await rag_ocr.ocr_pdf(str(pdf), "alice")
    await rag_ocr.ocr_pdf(str(pdf), "bob")
    assert len(seen_hashes) == 2
    assert seen_hashes[0] != seen_hashes[1]


@pytest.mark.asyncio
async def test_render_pages_serialized(tmp_path, monkeypatch):
    """漏洞 7：同一文档的页面渲染不得在多线程中并发执行。"""
    pdf = tmp_path / "two_blank.pdf"
    doc = fitz.open()
    doc.new_page()
    doc.new_page()
    doc.save(pdf)
    doc.close()

    active = 0
    max_active = 0
    lock = threading.Lock()

    def fake_render(page, max_edge=1600):
        nonlocal active, max_active
        with lock:
            active += 1
            max_active = max(max_active, active)
        time.sleep(0.05)
        with lock:
            active -= 1
        return b"png"

    async def fake_ocr(_cfg, _png, _idx):
        return "文字"

    _patch_ocr_env(monkeypatch, ocr_fn=fake_ocr)
    monkeypatch.setattr(rag_ocr, "_render_page_to_png", fake_render)
    monkeypatch.setattr(rag_ocr, "_PAGE_CONCURRENCY", 2)
    await rag_ocr.ocr_pdf(str(pdf), "u1")
    assert max_active == 1


def test_apply_context_prefixes_preserves_original_text():
    """漏洞 3：已有 original_text（QA 阶段写入的原文）不得被前缀阶段覆盖。"""
    chunk = SimpleNamespace(
        text="Q: 问题\nA: 答案",
        metadata={"original_text": "真正的原始分块文本", "qa_question": "问题"},
    )
    apply_context_prefixes([chunk], ["上下文前缀"])
    assert chunk.metadata["original_text"] == "真正的原始分块文本"
    assert chunk.metadata["context_prefix"] == "上下文前缀"
    assert chunk.text == "上下文前缀\n\nQ: 问题\nA: 答案"


@pytest.mark.asyncio
async def test_context_prefixes_report_failed_batches(monkeypatch):
    """漏洞 2a：上下文前缀批次失败必须通过 stats 暴露，而不是只写日志。"""
    stats: dict = {}

    def boom(*_args, **_kwargs):
        raise RuntimeError("timeout")

    monkeypatch.setattr(contextual, "_request_prefixes", boom)
    monkeypatch.setattr(contextual, "_CONTEXT_RETRY_BASE_SECONDS", 0.0)
    result = await contextual.generate_context_prefixes(
        "doc", ["chunk"], "key", model="m", base_url="https://x/v1", stats=stats
    )
    assert result == [""]
    assert stats["total_batches"] == 1
    assert stats["failed_batches"] == 1
    assert "timeout" in stats["last_error"]


@pytest.mark.asyncio
async def test_qa_pairs_report_failed_batches(monkeypatch):
    """漏洞 2b：QA 批次失败必须通过 stats 暴露。"""
    stats: dict = {}

    def boom(*_args, **_kwargs):
        raise RuntimeError("model down")

    monkeypatch.setattr(rag_qa, "_request_pairs", boom)
    monkeypatch.setattr(rag_qa, "_QA_RETRY_BASE_SECONDS", 0.0)
    out = await rag_qa.generate_qa_pairs(
        ["chunk"], "key", model="m", base_url="https://x/v1", stats=stats
    )
    assert out == [("", "")]
    assert stats["total_batches"] == 1
    assert stats["failed_batches"] == 1
    assert "model down" in stats["last_error"]


@pytest.mark.asyncio
async def test_ocr_cache_repository_upsert(monkeypatch):
    """漏洞 6（并发写）：重复写入同一页应更新而非撞唯一约束失败。"""
    import repository.ocr_cache as ocr_cache_repo
    from core.base import Base
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

    engine = create_async_engine("sqlite+aiosqlite://")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    monkeypatch.setattr(ocr_cache_repo, "get_session_factory", lambda: factory)
    try:
        await ocr_cache_repo.save_ocr_page_texts("h1", "m", {0: "a", 1: "b"})
        await ocr_cache_repo.save_ocr_page_texts("h1", "m", {0: "a2", 2: "c"})
        got = await ocr_cache_repo.get_ocr_page_texts("h1", "m", [0, 1, 2, 3])
        assert got == {0: "a2", 1: "b", 2: "c"}
    finally:
        await engine.dispose()


# ── P1 缺口：重试策略 / Retry-After / 模型必填 ───────────────────────────


def _status_error(status: int, headers: dict[str, str] | None = None) -> httpx.HTTPStatusError:
    request = httpx.Request("POST", "https://x/v1/chat/completions")
    response = httpx.Response(status, headers=headers or {}, request=request)
    return httpx.HTTPStatusError(f"status {status}", request=request, response=response)


def test_retry_policy_only_retries_transient_and_honors_retry_after():
    from core.infra.retry_policy import (
        is_retryable_exception,
        parse_retry_after,
        retry_delay_seconds,
    )

    assert is_retryable_exception(_status_error(429))
    assert is_retryable_exception(_status_error(503))
    assert is_retryable_exception(httpx.ReadTimeout("timed out"))
    assert not is_retryable_exception(_status_error(400))
    assert not is_retryable_exception(_status_error(401))
    assert not is_retryable_exception(RuntimeError("invalid parameter"))
    assert parse_retry_after("2.5") == 2.5
    assert parse_retry_after("not-a-date") is None
    err = _status_error(429, {"Retry-After": "3"})
    assert retry_delay_seconds(err, 0, base_seconds=0.5) == 3.0
    # Retry-After 超长时受上限约束
    assert retry_delay_seconds(_status_error(429, {"Retry-After": "600"}), 0) == 30.0
    # 无 Retry-After 时指数退避 + 抖动位于 [base, 1.25*base]
    delay = retry_delay_seconds(RuntimeError("timeout"), 1, base_seconds=0.5)
    assert 1.0 <= delay <= 1.25


@pytest.mark.asyncio
async def test_ocr_retry_honors_retry_after(monkeypatch, tmp_path):
    """OCR 429 时应按 Retry-After 等待后重试，而不是固定 sleep。"""
    blank = tmp_path / "blank.pdf"
    doc = fitz.open()
    doc.new_page()
    doc.save(blank)
    doc.close()
    calls: list[int] = []
    sleeps: list[float] = []

    async def fake_ocr_page(_cfg, _png, _page_index):
        calls.append(1)
        if len(calls) == 1:
            raise _status_error(429, {"Retry-After": "2"})
        return "重试后识别的文本"

    async def fake_sleep(seconds: float) -> None:
        sleeps.append(seconds)

    monkeypatch.setattr(rag_ocr, "resolve_ocr_config", lambda _u: _async_return(_CFG))
    monkeypatch.setattr(rag_ocr, "ocr_page", fake_ocr_page)
    monkeypatch.setattr(rag_ocr, "_cache_get", lambda *a: _async_return({}))
    monkeypatch.setattr(rag_ocr, "_cache_save", lambda *a: _async_return(None))
    monkeypatch.setattr(rag_ocr.asyncio, "sleep", fake_sleep)
    try:
        text = await rag_ocr.ocr_pdf(str(blank), "u1")
    finally:
        blank.unlink(missing_ok=True)
    assert len(calls) == 2
    assert sleeps == [2.0]
    assert "重试后识别的文本" in text


@pytest.mark.asyncio
async def test_ocr_does_not_retry_non_retryable_400(monkeypatch, tmp_path):
    blank = tmp_path / "blank_400.pdf"
    doc = fitz.open()
    doc.new_page()
    doc.save(blank)
    doc.close()
    calls: list[int] = []

    async def fake_ocr_page(_cfg, _png, _page_index):
        calls.append(1)
        raise _status_error(400)

    monkeypatch.setattr(rag_ocr, "resolve_ocr_config", lambda _u: _async_return(_CFG))
    monkeypatch.setattr(rag_ocr, "ocr_page", fake_ocr_page)
    monkeypatch.setattr(rag_ocr, "_cache_get", lambda *a: _async_return({}))
    monkeypatch.setattr(rag_ocr, "_cache_save", lambda *a: _async_return(None))
    try:
        with pytest.raises(RuntimeError, match="OCR 第 1 页识别失败"):
            await rag_ocr.ocr_pdf(str(blank), "u1")
    finally:
        blank.unlink(missing_ok=True)
    assert len(calls) == 1


async def _async_return(value):
    return value


@pytest.mark.asyncio
async def test_context_prefixes_retry_transient_then_success(monkeypatch):
    calls = 0
    stats: dict = {}

    def flaky(*_args, **_kwargs):
        nonlocal calls
        calls += 1
        if calls == 1:
            raise RuntimeError("503 Service Unavailable")
        return ["重试前缀"]

    monkeypatch.setattr(contextual, "_request_prefixes", flaky)
    monkeypatch.setattr(contextual, "_CONTEXT_RETRY_BASE_SECONDS", 0.0)
    result = await contextual.generate_context_prefixes(
        "doc", ["chunk"], "key", model="m", base_url="https://x/v1", stats=stats
    )
    assert calls == 2
    assert result == ["重试前缀"]
    assert stats["failed_batches"] == 0


@pytest.mark.asyncio
async def test_qa_pairs_retry_transient_then_success(monkeypatch):
    calls = 0
    stats: dict = {}

    def flaky(*_args, **_kwargs):
        nonlocal calls
        calls += 1
        if calls == 1:
            raise RuntimeError("502 Bad Gateway")
        return [("问", "答")]

    monkeypatch.setattr(rag_qa, "_request_pairs", flaky)
    monkeypatch.setattr(rag_qa, "_QA_RETRY_BASE_SECONDS", 0.0)
    out = await rag_qa.generate_qa_pairs(
        ["chunk"], "key", model="m", base_url="https://x/v1", stats=stats
    )
    assert calls == 2
    assert out == [("问", "答")]
    assert stats["failed_batches"] == 0


@pytest.mark.asyncio
async def test_context_prefixes_do_not_retry_non_retryable_400(monkeypatch):
    calls = 0
    stats: dict = {}

    def bad_request(*_args, **_kwargs):
        nonlocal calls
        calls += 1
        raise _status_error(400)

    monkeypatch.setattr(contextual, "_request_prefixes", bad_request)
    out = await contextual.generate_context_prefixes(
        "doc", ["chunk"], "key", model="m", base_url="https://x/v1", stats=stats
    )
    assert calls == 1
    assert out == [""]
    assert stats["failed_batches"] == 1


def test_llm_calls_require_explicit_model():
    """不再硬编码 DeepSeek 默认模型：缺模型必须显式报错。"""
    with pytest.raises(RuntimeError, match="LLM model not configured"):
        contextual._request_prefixes("p", "k", None, "https://x/v1", 1)
    with pytest.raises(RuntimeError, match="LLM model not configured"):
        rag_qa._request_pairs("p", "k", "  ", "https://x/v1", 1)
    with pytest.raises(RuntimeError, match="LLM model not configured"):
        rag_advanced._llm_chat_sync("p", "k", None, "https://x/v1")


def test_advanced_llm_retries_transient_then_success(monkeypatch):
    calls = 0

    class _Resp:
        def read(self) -> bytes:
            return json.dumps(
                {"choices": [{"message": {"content": "答案"}}], "usage": {}}
            ).encode()

    def fake_request(*_args, **_kwargs):
        nonlocal calls
        calls += 1
        if calls == 1:
            raise RuntimeError("503 Service Unavailable")
        return _Resp()

    monkeypatch.setattr(rag_advanced, "safe_request", fake_request)
    monkeypatch.setattr(rag_advanced, "_ADVANCED_RETRY_BASE_SECONDS", 0.0)
    assert rag_advanced._llm_chat_sync("提示词", "k", "test-model", "https://x/v1") == "答案"
    assert calls == 2


def test_index_generation_config_requires_model():
    from tasks.index_knowledge_item import _require_llm_generation_config

    with pytest.raises(RuntimeError, match="未配置可用的 LLM"):
        _require_llm_generation_config(
            {"api_key": "k", "base_url": "https://x/v1", "model": ""}, "问答对提取"
        )
    # 三项齐全时不抛错
    _require_llm_generation_config(
        {"api_key": "k", "base_url": "https://x/v1", "model": "m"}, "问答对提取"
    )
