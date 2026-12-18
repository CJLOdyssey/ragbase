"""PDF 增强解析（页级路由 + 页级缓存）单测。"""

from pathlib import Path
from unittest.mock import patch

import fitz
import pytest
import rag.rag_ocr as rag_ocr


def _make_pdf(path: Path) -> None:
    """第 1 页有正常文本层，第 2 页空白（模拟扫描页）。"""
    doc = fitz.open()
    page1 = doc.new_page()
    page1.insert_text(
        (72, 72),
        "This is a normal text layer page with enough characters to skip OCR.",
    )
    doc.new_page()
    doc.save(path)
    doc.close()


@pytest.mark.asyncio
async def test_ocr_only_scanned_pages_and_use_cache(tmp_path, monkeypatch):
    pdf = tmp_path / "mixed.pdf"
    _make_pdf(pdf)
    cfg = {"api_key": "k", "base_url": "https://x/v1", "model": "test-ocr"}
    cache: dict[int, str] = {}
    calls: list[int] = []

    async def fake_resolve(user_id: str):
        return cfg

    async def fake_ocr_page(_cfg, _png, page_index):
        calls.append(page_index)
        return "扫描页识别文本"

    async def fake_cache_get(_h, _m, indexes):
        return {i: cache[i] for i in indexes if i in cache}

    async def fake_cache_save(_h, _m, texts):
        cache.update(texts)

    monkeypatch.setattr(rag_ocr, "resolve_ocr_config", fake_resolve)
    monkeypatch.setattr(rag_ocr, "ocr_page", fake_ocr_page)
    monkeypatch.setattr(rag_ocr, "_cache_get", fake_cache_get)
    monkeypatch.setattr(rag_ocr, "_cache_save", fake_cache_save)

    text = await rag_ocr.ocr_pdf(str(pdf), "u1")
    # 有文本层的第 1 页不调用 OCR，只识别空白第 2 页
    assert calls == [1]
    assert "normal text layer page" in text
    assert "扫描页识别文本" in text

    # 第二次（如索引阶段）直接命中页级缓存，不再调用 OCR
    calls.clear()
    text2 = await rag_ocr.ocr_pdf(str(pdf), "u1")
    assert calls == []
    assert text2 == text


def test_page_text_usable_and_ocr_model_capability():
    assert rag_ocr._page_text_usable("这是一段足够长的正常页面文本内容用于判断文本层可用性")
    assert not rag_ocr._page_text_usable("")
    assert not rag_ocr._page_text_usable("短")
    assert rag_ocr._is_ocr_capable_model("deepseek-ai/DeepSeek-OCR", None)
    assert rag_ocr._is_ocr_capable_model("Qwen/Qwen2.5-VL-72B", {"Qwen/Qwen2.5-VL-72B": "ocr"})
    assert not rag_ocr._is_ocr_capable_model("Qwen/Qwen2.5-VL-72B", {"Qwen/Qwen2.5-VL-72B": "llm"})


@pytest.mark.asyncio
async def test_resolve_ocr_config_skips_empty_base_url(monkeypatch):
    class _Row:
        id = "k1"
        models = "deepseek-ai/DeepSeek-OCR"
        model_types = None
        advanced_config = None
        encrypted_key = "enc"
        base_url = ""

    async def fake_rows(_user_id, _cap):
        return [_Row()]

    monkeypatch.setattr("repository.keys_resolve._usable_key_rows", fake_rows)
    import repository.keys_policy as keys_policy

    monkeypatch.setattr(keys_policy, "is_model_enabled", lambda _cfg, _m: True)
    assert await rag_ocr.resolve_ocr_config("u1") is None


@pytest.mark.asyncio
async def test_ocr_pdf_without_config_raises(monkeypatch):
    async def no_cfg(_user_id):
        return None

    monkeypatch.setattr(rag_ocr, "resolve_ocr_config", no_cfg)
    with patch.object(rag_ocr, "ocr_page"):
        with pytest.raises(RuntimeError, match="OCR 模型"):
            await rag_ocr.ocr_pdf("whatever.pdf", "u1")
