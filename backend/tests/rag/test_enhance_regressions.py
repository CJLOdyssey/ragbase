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
import threading
import time
from pathlib import Path
from types import SimpleNamespace

import fitz
import pytest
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
