"""解析与分块质量回归：编码探测、旧格式提示、PDF 乱码兜底与结构边界。"""

from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from rag import rag_parsing
from rag.rag_chunking import semantic_chunk
from rag.rag_parsing import extract_text, legacy_format_hint, text_looks_garbled
from tasks.index_knowledge_item import _index_knowledge_item

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures"


class TestTextEncoding:
    def test_gbk_text_is_decoded(self, tmp_path: Path):
        p = tmp_path / "gbk.txt"
        p.write_bytes("中文知识库内容".encode("gb18030"))
        assert extract_text(p) == "中文知识库内容"

    def test_utf8_bom_text_is_decoded(self, tmp_path: Path):
        p = tmp_path / "bom.md"
        p.write_bytes("# 标题".encode("utf-8-sig"))
        assert extract_text(p) == "# 标题"

    def test_utf16le_without_bom_is_decoded(self, tmp_path: Path):
        p = tmp_path / "utf16le.txt"
        p.write_bytes("utf16 without bom content".encode("utf-16-le"))
        assert extract_text(p) == "utf16 without bom content"

    def test_utf16_bom_text_is_decoded(self, tmp_path: Path):
        p = tmp_path / "utf16.csv"
        p.write_bytes("名称,数量\n苹果,3\n".encode("utf-16"))
        text = extract_text(p)
        assert "名称,数量" in text
        assert "苹果,3" in text


class TestLegacyFormats:
    @pytest.mark.parametrize("suffix", [".xls", ".ppt"])
    def test_legacy_ole_returns_empty_not_garbled(self, tmp_path: Path, suffix: str):
        p = tmp_path / f"old{suffix}"
        p.write_bytes(b"\xd0\xcf\x11\xe0legacy-binary")
        assert extract_text(p) == ""
        assert legacy_format_hint(p) is not None

    def test_non_legacy_has_no_hint(self, tmp_path: Path):
        assert legacy_format_hint(tmp_path / "a.xlsx") is None


class TestLegacyOfficeCompatibility:
    def test_doc_extracts_paragraphs(self):
        text = extract_text(FIXTURES / "legacy_sample.doc")
        assert "旧版文档内容 LegacyDoc" in text
        assert "第二段 旧版兼容解析" in text

    def test_doc_fallback_without_soffice(self, monkeypatch):
        monkeypatch.setattr(
            rag_parsing, "_convert_legacy_via_soffice", lambda *a, **k: None
        )
        text = extract_text(FIXTURES / "legacy_sample.doc")
        assert "旧版文档内容 LegacyDoc" in text
        assert "慃汯湡" not in text

    def test_xls_extracts_sheet_cells(self):
        text = extract_text(FIXTURES / "legacy_sample.xls")
        assert "[工作表 1]" in text
        assert "名称 | 数量" in text
        assert "苹果 | 3" in text

    def test_ppt_extracts_slide_text(self):
        text = extract_text(FIXTURES / "legacy_sample.ppt")
        assert "旧版幻灯片" in text
        assert "要点一 旧版PPT兼容" in text
        assert "要点二 纯Python兜底" in text
        assert "Click to edit Master title style" not in text

    def test_ppt_fallback_without_soffice(self, monkeypatch):
        monkeypatch.setattr(
            rag_parsing, "_convert_legacy_via_soffice", lambda *a, **k: None
        )
        text = extract_text(FIXTURES / "legacy_sample.ppt")
        assert "旧版幻灯片" in text
        assert "要点二 纯Python兜底" in text
        assert "___PPT10" not in text

    def test_soffice_missing_returns_none(self, monkeypatch, tmp_path: Path):
        monkeypatch.setattr(rag_parsing.shutil, "which", lambda _: None)
        assert (
            rag_parsing._convert_legacy_via_soffice(
                tmp_path / "legacy_sample.doc", "docx"
            )
            is None
        )

    def test_soffice_no_output_and_timeout_return_none(self, monkeypatch, tmp_path: Path):
        monkeypatch.setattr(rag_parsing.shutil, "which", lambda _: "/bin/true")
        assert (
            rag_parsing._convert_legacy_via_soffice(
                tmp_path / "legacy_sample.doc", "docx"
            )
            is None
        )

        def _timeout(*args, **kwargs):
            raise rag_parsing.subprocess.TimeoutExpired("soffice", 30)

        monkeypatch.setattr(rag_parsing.subprocess, "run", _timeout)
        assert (
            rag_parsing._convert_legacy_via_soffice(
                tmp_path / "legacy_sample.doc", "docx"
            )
            is None
        )

    def test_is_ole_file_missing_path(self, tmp_path: Path):
        assert rag_parsing._is_ole_file(tmp_path / "missing.doc") is False

    def test_ppt_bytes_decoding(self):
        assert rag_parsing._decode_ppt_bytes(b"") == ""
        assert rag_parsing._decode_ppt_bytes(b"hello") == "hello"
        assert "幻灯片" in rag_parsing._decode_ppt_bytes("幻灯片".encode("gb18030"))
        assert rag_parsing._decode_ppt_bytes(b"caf\xe9") == "café"
        assert rag_parsing._decode_ppt_bytes(b"\x81") == "\ufffd"


class TestGarbledDetection:
    def test_detects_mojibake(self):
        assert text_looks_garbled("锟斤拷锟斤拷") is True
        assert text_looks_garbled("normal text \ufffd\ufffd") is True

    def test_normal_text_is_not_garbled(self):
        assert text_looks_garbled("这是正常的中文内容，包含 English 123。") is False

    def test_blank_text_is_not_garbled(self):
        assert text_looks_garbled("   \n") is False


class TestPdfExtraction:
    def test_prefers_mupdf_when_clean(self, tmp_path: Path):
        p = tmp_path / "doc.pdf"
        p.write_bytes(b"%PDF-1.4")
        with (
            patch(
                "rag.rag_parsing._extract_pdf_via_mupdf",
                return_value="[第 1 页]\n正常内容",
            ),
            patch("rag.rag_parsing._extract_pdf_via_pypdf") as fallback,
        ):
            text = extract_text(p)
        assert "正常内容" in text
        fallback.assert_not_called()

    def test_falls_back_to_pypdf_when_mupdf_garbled(self, tmp_path: Path):
        p = tmp_path / "doc.pdf"
        p.write_bytes(b"%PDF-1.4")
        with (
            patch("rag.rag_parsing._extract_pdf_via_mupdf", return_value="锟斤拷"),
            patch(
                "rag.rag_parsing._extract_pdf_via_pypdf",
                return_value="[第 1 页]\n可读内容",
            ),
        ):
            text = extract_text(p)
        assert "可读内容" in text


class TestChunkBoundaries:
    def test_pdf_page_markers_split_sections(self):
        text = "[第 1 页]\n第一页内容。\n\n[第 2 页]\n第二页内容。"
        chunks = semantic_chunk(
            text, session_id="s", chunk_size=200, overlap=20, unit="char"
        )
        assert len(chunks) == 2
        assert "第一页内容" in chunks[0].text
        assert "第二页" not in chunks[0].text
        assert "第二页内容" in chunks[1].text
        assert "第一页" not in chunks[1].text

    def test_char_window_snaps_to_sentence_boundary(self):
        text = "甲" * 80 + "。" + "乙" * 80
        chunks = semantic_chunk(
            text, session_id="s", chunk_size=100, overlap=10, unit="char"
        )
        assert len(chunks) > 1
        assert chunks[0].text.endswith("。")
        assert "乙" not in chunks[0].text
        assert all(len(c.text) <= 100 for c in chunks)


@pytest.mark.asyncio
async def test_garbled_pdf_index_uses_ocr(tmp_path: Path):
    pdf_path = tmp_path / "scan.pdf"
    pdf_path.write_bytes(b"%PDF-1.4\n")

    knowledge_item = MagicMock()
    knowledge_item.id = "a1"
    knowledge_item.user_id = "u1"
    knowledge_item.name = "扫描件"
    knowledge_item.source = "upload"
    knowledge_item.storage_path = str(pdf_path)
    knowledge_item.knowledge_base_id = "kb-1"
    knowledge_item.tags = []

    kb = MagicMock()
    kb.embed_model = None
    kb.parser_config = {}

    provider_cls = MagicMock()
    provider = MagicMock()
    provider.model = "m"
    provider.embed = AsyncMock(return_value=[[0.1] * 8])
    provider_cls.return_value = provider

    store = MagicMock()
    store.clear_knowledge_item = AsyncMock()
    store.add = AsyncMock()
    set_index_result = AsyncMock()

    with (
        patch(
            "repository.knowledge_items.get_knowledge_item",
            AsyncMock(return_value=knowledge_item),
        ),
        patch(
            "repository.knowledge_items.set_knowledge_item_index_result",
            set_index_result,
        ),
        patch(
            "repository.index_progress.get_index_progress",
            AsyncMock(return_value=None),
        ),
        patch("repository.index_progress.set_index_progress", AsyncMock()),
        patch("repository.knowledge_bases.get_kb", AsyncMock(return_value=kb)),
        patch(
            "repository.keys.get_embedding_config",
            AsyncMock(
                return_value={
                    "api_key": "sk-test",
                    "base_url": "https://example.com/v1",
                    "model": "m",
                }
            ),
        ),
        patch("rag.rag_parsing.extract_text", return_value="锟斤拷锟斤拷"),
        patch(
            "rag.rag_ocr.ocr_pdf",
            AsyncMock(return_value="[第 1 页]\nOCR 正常内容 ABC-12345"),
        ),
        patch("rag.rag_embedding.EmbeddingProvider", provider_cls),
        patch("rag.rag_store.PgVectorStore", return_value=store),
    ):
        result = await _index_knowledge_item("a1", "u1")

    assert result["indexed"] is True
    chunks = store.add.call_args.args[0]
    assert "OCR 正常内容" in chunks[0].text
