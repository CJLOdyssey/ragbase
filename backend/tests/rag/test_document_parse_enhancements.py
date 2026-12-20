"""Office 结构化解析、内嵌图片 OCR 与统一解析入口的回归测试。"""

from __future__ import annotations

import zipfile
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
from rag.rag_document_parse import parse_document_text
from rag.rag_ocr import ocr_image_bytes
from rag.rag_parsing import extract_embedded_images, extract_text

pytestmark = pytest.mark.unit

_W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
_X_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
_A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main"
_P_NS = "http://schemas.openxmlformats.org/presentationml/2006/main"

_PNG_BYTES = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\tpHYs\x00\x00\x0e\xc3"
    b"\x00\x00\x0e\xc3\x01\xc7\x6f\xa8\x64\x00\x00\x00\x0bIDATx\x9cc`\x00"
    b"\x00\x00\x02\x00\x01\xe2!\xbc3\x00\x00\x00\x00IEND\xaeB`\x82"
)


def _docx_with_table_and_image(path: Path) -> None:
    def cell(text: str) -> str:
        return f"<w:tc><w:p><w:r><w:t>{text}</w:t></w:r></w:p></w:tc>"

    document = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        f'<w:document xmlns:w="{_W_NS}"><w:body>'
        "<w:p><w:r><w:t>表前段落</w:t></w:r></w:p>"
        f"<w:tbl><w:tr>{cell('姓名')}{cell('部门')}</w:tr>"
        f"<w:tr>{cell('张三')}{cell('市场部')}</w:tr></w:tbl>"
        "<w:p><w:r><w:t>表后段落</w:t></w:r></w:p>"
        "</w:body></w:document>"
    )
    with zipfile.ZipFile(path, "w") as zf:
        zf.writestr("word/document.xml", document)
        zf.writestr("word/media/image1.png", _PNG_BYTES)
        zf.writestr("word/media/notes.txt", "ignored")


def _pptx_with_table(path: Path) -> None:
    def cell(text: str) -> str:
        return f"<a:tc><a:txBody><a:p><a:r><a:t>{text}</a:t></a:r></a:p></a:txBody></a:tc>"

    slide = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        f'<p:sld xmlns:p="{_P_NS}" xmlns:a="{_A_NS}"><p:cSld><p:spTree>'
        "<p:sp><p:txBody><a:p><a:r><a:t>页首标题</a:t></a:r></a:p></p:txBody></p:sp>"
        f"<a:tbl><a:tr>{cell('指标')}{cell('数值')}</a:tr>"
        f"<a:tr>{cell('转化率')}{cell('12%')}</a:tr></a:tbl>"
        "</p:spTree></p:cSld></p:sld>"
    )
    with zipfile.ZipFile(path, "w") as zf:
        zf.writestr("ppt/slides/slide1.xml", slide)
        zf.writestr("ppt/media/image1.jpg", b"\xff\xd8\xff\xe0fakejpg")


def _xlsx_with_gap(path: Path) -> None:
    shared = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        f'<sst xmlns="{_X_NS}">'
        "<si><t>名称</t></si><si><t>数量</t></si>"
        "<si><t>备注</t></si><si><t>苹果</t></si>"
        "</sst>"
    )
    sheet = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        f'<worksheet xmlns="{_X_NS}"><sheetData>'
        '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c>'
        '<c r="C1" t="s"><v>2</v></c></row>'
        '<row r="2"><c r="A2" t="s"><v>3</v></c><c r="C2" t="n"><v>42</v></c></row>'
        "</sheetData></worksheet>"
    )
    with zipfile.ZipFile(path, "w") as zf:
        zf.writestr("xl/sharedStrings.xml", shared)
        zf.writestr("xl/worksheets/sheet1.xml", sheet)


class TestStructuredOfficeParsing:
    def test_xlsx_renders_markdown_and_keeps_empty_column_position(self, tmp_path):
        path = tmp_path / "gap.xlsx"
        _xlsx_with_gap(path)
        text = extract_text(path)
        assert "[工作表 1]" in text
        assert "| 名称 | 数量 | 备注 |" in text
        assert "| --- | --- | --- |" in text
        # B2 缺失必须补空单元格，不能把 42 错位挤到“数量”列。
        assert "| 苹果 |  | 42 |" in text

    def test_docx_renders_table_in_body_order_without_duplicate_cells(self, tmp_path):
        path = tmp_path / "ordered.docx"
        _docx_with_table_and_image(path)
        text = extract_text(path)
        assert text.index("表前段落") < text.index("| 姓名 | 部门 |") < text.index("表后段落")
        assert "| 张三 | 市场部 |" in text
        assert text.count("市场部") == 1

    def test_pptx_renders_table_and_keeps_outside_paragraph_once(self, tmp_path):
        path = tmp_path / "deck.pptx"
        _pptx_with_table(path)
        text = extract_text(path)
        assert "[幻灯片 1]" in text
        assert "| 指标 | 数值 |" in text
        assert "| 转化率 | 12% |" in text
        assert text.count("页首标题") == 1
        assert text.count("转化率") == 1

    def test_extract_embedded_images_only_returns_supported_media(self, tmp_path):
        path = tmp_path / "with-image.docx"
        _docx_with_table_and_image(path)
        images = extract_embedded_images(path)
        assert [(img.name, img.mime) for img in images] == [
            ("word/media/image1.png", "image/png")
        ]
        assert images[0].data == _PNG_BYTES
        pptx = tmp_path / "with-image.pptx"
        _pptx_with_table(pptx)
        assert [img.mime for img in extract_embedded_images(pptx)] == ["image/jpeg"]


class TestUnifiedDocumentParse:
    @pytest.mark.asyncio
    async def test_image_index_ocr_appends_image_text_and_reports_engine(self, tmp_path):
        path = tmp_path / "with-image.docx"
        _docx_with_table_and_image(path)
        plan = SimpleNamespace(pdf_enhanced_parsing=False, image_index=True)
        ocr_mock = AsyncMock(return_value="图片中的印章文字")
        with (
            patch(
                "rag.rag_ocr.resolve_ocr_config",
                AsyncMock(return_value={"api_key": "k", "base_url": "https://x", "model": "ocr"}),
            ),
            patch("rag.rag_ocr.ocr_image_bytes", ocr_mock),
        ):
            parsed = await parse_document_text(str(path), "u1", plan)
        assert parsed.parse_engine == "docx+image-ocr"
        assert parsed.image_count == 1
        assert "图片中的印章文字" in parsed.text
        assert "[文档图片 1：word/media/image1.png]" in parsed.text
        ocr_mock.assert_awaited_once()
        assert ocr_mock.call_args.kwargs["user_id"] == "u1"

    @pytest.mark.asyncio
    async def test_image_index_disabled_skips_ocr_and_engine_suffix(self, tmp_path):
        path = tmp_path / "with-image.docx"
        _docx_with_table_and_image(path)
        plan = SimpleNamespace(pdf_enhanced_parsing=False, image_index=False)
        with patch("rag.rag_ocr.ocr_image_bytes", AsyncMock()) as ocr_mock:
            parsed = await parse_document_text(str(path), "u1", plan)
        ocr_mock.assert_not_awaited()
        assert parsed.parse_engine == "docx"
        assert parsed.image_count == 0
        assert "图片中的印章文字" not in parsed.text

    @pytest.mark.asyncio
    async def test_image_index_without_media_does_not_require_ocr_config(self, tmp_path):
        path = tmp_path / "plain.docx"
        _docx_with_table_and_image(path)
        with zipfile.ZipFile(path, "w") as zf:
            zf.writestr(
                "word/document.xml",
                f'<w:document xmlns:w="{_W_NS}"><w:body>'
                "<w:p><w:r><w:t>纯文字</w:t></w:r></w:p></w:body></w:document>",
            )
        plan = SimpleNamespace(pdf_enhanced_parsing=False, image_index=True)
        with patch("rag.rag_ocr.resolve_ocr_config", AsyncMock()) as resolve_mock:
            parsed = await parse_document_text(str(path), "u1", plan)
        resolve_mock.assert_not_awaited()
        assert parsed.parse_engine == "docx"
        assert "纯文字" in parsed.text

    @pytest.mark.asyncio
    async def test_image_index_with_media_but_no_ocr_config_fails_clearly(self, tmp_path):
        path = tmp_path / "with-image.docx"
        _docx_with_table_and_image(path)
        plan = SimpleNamespace(pdf_enhanced_parsing=False, image_index=True)
        with patch("rag.rag_ocr.resolve_ocr_config", AsyncMock(return_value=None)):
            with pytest.raises(ValueError, match="图片自动索引.*未配置可用的 OCR 模型"):
                await parse_document_text(str(path), "u1", plan)

    @pytest.mark.asyncio
    async def test_image_index_ocr_failure_names_image(self, tmp_path):
        path = tmp_path / "with-image.docx"
        _docx_with_table_and_image(path)
        plan = SimpleNamespace(pdf_enhanced_parsing=False, image_index=True)
        with (
            patch(
                "rag.rag_ocr.resolve_ocr_config",
                AsyncMock(return_value={"api_key": "k", "base_url": "https://x", "model": "ocr"}),
            ),
            patch(
                "rag.rag_ocr.ocr_image_bytes",
                AsyncMock(side_effect=RuntimeError("429 rate limited")),
            ),
        ):
            with pytest.raises(ValueError) as exc:
                await parse_document_text(str(path), "u1", plan)
        assert "word/media/image1.png" in str(exc.value)
        assert "429 rate limited" in str(exc.value)


class TestImageOcrBytes:
    @pytest.mark.asyncio
    async def test_cache_miss_calls_ocr_with_mime_and_saves(self, monkeypatch):
        cfg = {"api_key": "k", "base_url": "https://x/v1", "model": "ocr"}
        ocr_page = AsyncMock(return_value="  识别结果  ")
        cache_save = AsyncMock()
        monkeypatch.setattr("rag.rag_ocr.ocr_page", ocr_page)
        monkeypatch.setattr("rag.rag_ocr._cache_get", AsyncMock(return_value={}))
        monkeypatch.setattr("rag.rag_ocr._cache_save", cache_save)
        text = await ocr_image_bytes(
            cfg, b"jpeg-bytes", user_id="u1", name="img.jpg", mime="image/jpeg"
        )
        assert text == "识别结果"
        ocr_page.assert_awaited_once()
        assert ocr_page.call_args.kwargs["mime"] == "image/jpeg"
        cache_save.assert_awaited_once()

    @pytest.mark.asyncio
    async def test_cache_hit_skips_ocr(self, monkeypatch):
        cfg = {"api_key": "k", "base_url": "https://x/v1", "model": "ocr"}
        ocr_page = AsyncMock(return_value="不应调用")
        monkeypatch.setattr("rag.rag_ocr.ocr_page", ocr_page)
        monkeypatch.setattr("rag.rag_ocr._cache_get", AsyncMock(return_value={0: "缓存文字"}))
        text = await ocr_image_bytes(
            cfg, b"png-bytes", user_id="u1", name="img.png", mime="image/png"
        )
        assert text == "缓存文字"
        ocr_page.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_retries_retryable_error_then_succeeds(self, monkeypatch):
        cfg = {"api_key": "k", "base_url": "https://x/v1", "model": "ocr"}
        ocr_page = AsyncMock(side_effect=[TimeoutError("timeout"), "ok"])
        monkeypatch.setattr("rag.rag_ocr.ocr_page", ocr_page)
        monkeypatch.setattr("rag.rag_ocr._cache_get", AsyncMock(return_value={}))
        monkeypatch.setattr("rag.rag_ocr._cache_save", AsyncMock())
        monkeypatch.setattr("rag.rag_ocr.is_retryable_exception", lambda exc: isinstance(exc, TimeoutError))
        monkeypatch.setattr("rag.rag_ocr.retry_delay_seconds", lambda *_a, **_k: 0)
        monkeypatch.setattr("rag.rag_ocr.asyncio.sleep", AsyncMock())
        text = await ocr_image_bytes(
            cfg, b"png-bytes", user_id="u1", name="img.png", mime="image/png"
        )
        assert text == "ok"
        assert ocr_page.await_count == 2
