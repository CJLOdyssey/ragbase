"""rag_parsing.py 补充单测：.doc（OLE 复合文档）、ipynb、内联 xlsx 与文档元数据提取。"""

from __future__ import annotations

import json
import sys
import types
import zipfile
from pathlib import Path

import pytest
from pypdf import PdfWriter
from rag import rag_parsing
from rag.rag_parsing import (
    _decode_word_utf16,
    _extract_doc_via_mupdf,
    _extract_doc_via_olefile,
    _extract_docx_metadata,
    _extract_ipynb,
    _extract_pdf_metadata,
    extract_metadata,
    extract_text,
)

pytestmark = pytest.mark.unit


# ---------------------------------------------------------------------------
# .doc（OLE 复合文档）（OLE 复合文档）
# ---------------------------------------------------------------------------


class _FakeStream:
    def __init__(self, data: bytes) -> None:
        self._data = data

    def read(self) -> bytes:
        return self._data


def _install_fake_olefile(monkeypatch, *, is_ole: bool = True, raw: bytes = b"",
                          exists: bool = True, raise_on_open: bool = False) -> dict:
    """把假的 olefile 模块注入 sys.modules，并返回状态记录字典。"""
    state: dict = {"closed": False}

    class _FakeOle:
        def __init__(self, path: str) -> None:
            if raise_on_open:
                raise OSError("corrupt ole")

        def exists(self, name: str) -> bool:
            return exists and name == "WordDocument"

        def openstream(self, name: str) -> _FakeStream:
            return _FakeStream(raw)

        def close(self) -> None:
            state["closed"] = True

    fake = types.ModuleType("olefile")
    fake.isOleFile = lambda path: is_ole  # type: ignore[attr-defined]
    fake.OleFileIO = _FakeOle  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "olefile", fake)
    return state


class TestBinaryDoc:
    def test_dispatch_non_ole_doc_returns_empty(self, tmp_path):
        """.doc 既非 OLE 也不像文档：两条兜底路径都失败时返回空串。"""
        p = tmp_path / "old.doc"
        p.write_bytes(b"not an ole compound file")
        assert extract_text(p) == ""

    def test_olefile_reads_worddocument_stream(self, monkeypatch, tmp_path):
        raw = "第一章 概述\n这是正文内容".encode("utf-16-le")
        state = _install_fake_olefile(monkeypatch, raw=raw)
        text = _extract_doc_via_olefile(tmp_path / "a.doc")
        assert "第一章" in text
        assert "这是正文内容" in text
        assert state["closed"] is True

    def test_olefile_not_ole_returns_empty(self, monkeypatch, tmp_path):
        _install_fake_olefile(monkeypatch, is_ole=False)
        assert _extract_doc_via_olefile(tmp_path / "a.doc") == ""

    def test_olefile_open_error_returns_empty(self, monkeypatch, tmp_path):
        _install_fake_olefile(monkeypatch, raise_on_open=True)
        assert _extract_doc_via_olefile(tmp_path / "a.doc") == ""

    def test_olefile_missing_worddocument_stream(self, monkeypatch, tmp_path):
        _install_fake_olefile(monkeypatch, exists=False)
        assert _extract_doc_via_olefile(tmp_path / "a.doc") == ""


class TestDecodeWordUtf16:
    def test_keeps_readable_chinese_segments(self):
        raw = "测试内容".encode("utf-16-le") + b"\x00\x00" + "尾部词".encode("utf-16-le")
        text = _decode_word_utf16(raw)
        assert "测试内容" in text
        assert "尾部词" in text

    def test_drops_isolated_single_chars(self):
        # 单字符片段不构成有意义文本，应被丢弃。
        raw = "中".encode("utf-16-le") + b"\x00\x00" + "好".encode("utf-16-le")
        assert _decode_word_utf16(raw) == ""

    def test_odd_length_tail_is_ignored(self):
        raw = "有效文本".encode("utf-16-le") + b"\x41"
        text = _decode_word_utf16(raw)
        assert "有效文本" in text


class TestMupdfFallback:
    def test_import_error_returns_empty(self, monkeypatch, tmp_path):
        monkeypatch.setitem(sys.modules, "fitz", None)
        assert _extract_doc_via_mupdf(tmp_path / "a.doc") == ""

    def test_reads_pages_and_skips_blank(self, monkeypatch, tmp_path):
        closed = {"v": False}

        class _Page:
            def __init__(self, t: str) -> None:
                self._t = t

            def get_text(self) -> str:
                return self._t

        class _Doc:
            def __init__(self) -> None:
                self.pages = [_Page("第一页"), _Page("   "), _Page("第二页")]

            def __iter__(self):
                return iter(self.pages)

            def close(self) -> None:
                closed["v"] = True

        fake = types.ModuleType("fitz")
        fake.open = lambda path: _Doc()  # type: ignore[attr-defined]
        monkeypatch.setitem(sys.modules, "fitz", fake)

        assert _extract_doc_via_mupdf(tmp_path / "a.doc") == "第一页\n\n第二页"
        assert closed["v"] is True

    def test_open_error_returns_empty(self, monkeypatch, tmp_path):
        def _boom(path):
            raise RuntimeError("bad file")

        fake = types.ModuleType("fitz")
        fake.open = _boom  # type: ignore[attr-defined]
        monkeypatch.setitem(sys.modules, "fitz", fake)
        assert _extract_doc_via_mupdf(tmp_path / "a.doc") == ""


# ---------------------------------------------------------------------------
# ipynb
# ---------------------------------------------------------------------------


class TestIpynb:
    def _notebook(self) -> dict:
        return {
            "cells": [
                "not-a-dict",
                {"cell_type": "markdown", "source": ["# 标题\n", "说明文字"]},
                {
                    "cell_type": "code",
                    "source": "print('hi')",
                    "outputs": [
                        "bad-output",
                        {"output_type": "stream", "text": ["hi\n", "there\n"]},
                        {"output_type": "execute_result", "data": {"text/plain": ["42"]}},
                        {"output_type": "display_data", "data": {"text/plain": "图表"}},
                        {"output_type": "stream", "text": "  "},
                    ],
                },
            ]
        }

    def test_extracts_markdown_code_and_outputs(self, tmp_path):
        p = tmp_path / "nb.ipynb"
        p.write_text(json.dumps(self._notebook()), encoding="utf-8")
        text = extract_text(p)
        assert "# 标题" in text
        assert "说明文字" in text
        assert "[代码]\nprint('hi')" in text
        assert "[输出]\nhi\nthere" in text
        assert "[输出]\n42" in text
        assert "[输出]\n图表" in text

    def test_invalid_json_returns_empty(self, tmp_path):
        p = tmp_path / "bad.ipynb"
        p.write_text("{not json", encoding="utf-8")
        assert _extract_ipynb(p) == ""


# ---------------------------------------------------------------------------
# XLSX 内联字符串
# ---------------------------------------------------------------------------


class TestXlsxInline:
    def test_inline_string_cell_is_extracted(self, tmp_path):
        ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
        sheet = (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            f'<worksheet xmlns="{ns}"><sheetData><row>'
            f'<c r="A1" t="inlineStr"><is><t>内联文本</t></is></c>'
            f'<c r="B1" t="n"><v>7</v></c>'
            "</row></sheetData></worksheet>"
        )
        p = tmp_path / "inline.xlsx"
        with zipfile.ZipFile(p, "w") as zf:
            zf.writestr("xl/worksheets/sheet1.xml", sheet)
        assert "内联文本 | 7" in extract_text(p)


# ---------------------------------------------------------------------------
# PDF / DOCX 元数据
# ---------------------------------------------------------------------------


def _write_pdf(path: Path, metadata: dict[str, str] | None = None) -> None:
    writer = PdfWriter()
    writer.add_blank_page(width=100, height=100)
    if metadata:
        writer.add_metadata(metadata)
    with open(path, "wb") as f:
        writer.write(f)


class TestMetadata:
    def test_pdf_metadata_extracted(self, tmp_path):
        p = tmp_path / "with_meta.pdf"
        _write_pdf(
            p,
            {"/Author": "张三", "/Title": "演示文档", "/CreationDate": "D:20260101120000Z"},
        )
        meta = extract_metadata(p)
        assert meta["author"] == "张三"
        assert meta["title"] == "演示文档"
        assert isinstance(meta["creation_date"], str)

    def test_corrupt_pdf_metadata_returns_none_dict(self, tmp_path):
        p = tmp_path / "bad.pdf"
        p.write_bytes(b"not a pdf")
        assert _extract_pdf_metadata(p) == {
            "author": None,
            "creation_date": None,
            "title": None,
        }

    def test_unsupported_suffix_returns_none_dict(self, tmp_path):
        p = tmp_path / "a.txt"
        p.write_text("hello", encoding="utf-8")
        assert extract_metadata(p) == {
            "author": None,
            "creation_date": None,
            "title": None,
        }

    def test_docx_metadata_extracted(self, tmp_path):
        core = (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<cp:coreProperties '
            'xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" '
            'xmlns:dc="http://purl.org/dc/elements/1.1/" '
            'xmlns:dcterms="http://purl.org/dc/terms/">'
            "<dc:creator>李四</dc:creator><dc:title>报告</dc:title>"
            "<dcterms:created>2026-01-01T00:00:00Z</dcterms:created>"
            "</cp:coreProperties>"
        )
        p = tmp_path / "meta.docx"
        with zipfile.ZipFile(p, "w") as zf:
            zf.writestr("docProps/core.xml", core)
        meta = _extract_docx_metadata(p)
        assert meta == {"author": "李四", "creation_date": "2026-01-01T00:00:00Z", "title": "报告"}

    def test_docx_metadata_missing_core_props(self, tmp_path):
        p = tmp_path / "nocore.docx"
        with zipfile.ZipFile(p, "w") as zf:
            zf.writestr("word/document.xml", "<x/>")
        assert _extract_docx_metadata(p) == {
            "author": None,
            "creation_date": None,
            "title": None,
        }

    def test_docx_metadata_bad_zip_returns_none_dict(self, tmp_path):
        p = tmp_path / "bad.docx"
        p.write_bytes(b"not a zip")
        assert _extract_docx_metadata(p) == {
            "author": None,
            "creation_date": None,
            "title": None,
        }

    def test_corrupt_pdf_extract_text_returns_empty(self, tmp_path):
        p = tmp_path / "corrupt.pdf"
        p.write_bytes(b"not a pdf")
        assert rag_parsing.extract_text(p) == ""
