"""knowledge_items 路由的补充测试——填补覆盖率空白。

覆盖现有测试文件未触及的纯辅助函数和路由。
"""

from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from routers.knowledge_items import (
    _candidate_import_urls,
    _extract_format,
    _fetch_public,
    _sanitize_tags,
    _validate,
)

pytestmark = pytest.mark.unit


def _fake_knowledge_item(**overrides) -> SimpleNamespace:
    defaults = dict(
        id="a1",
        user_id="admin-login",
        name="doc.pdf",
        knowledge_item_type="document",
        format="pdf",
        indexed=True,
        index_error=None,
        knowledge_base_id=None,
        source="upload",
        source_ref=None,
        tags=[],
        updated_at=None,
        usage_count=0,
        size_bytes=100,
        storage_path="/tmp/doc.pdf",
        parse_config=None,
    )
    defaults.update(overrides)
    return SimpleNamespace(**defaults)


# ── 纯辅助函数 ─────────────────────────────────────────────────────


class TestExtractFormat:
    def test_pdf(self):
        assert _extract_format("report.pdf") == "pdf"

    def test_no_extension(self):
        assert _extract_format("README") == "unknown"

    def test_uppercase(self):
        assert _extract_format("FILE.PDF") == "pdf"

    def test_dot_prefix_stripped(self):
        assert _extract_format("file.tar.gz") == "gz"


class TestValidate:
    def test_image_png(self):
        assert _validate("image/png", 1000) == "image"

    def test_image_jpeg(self):
        assert _validate("image/jpeg", 1000) == "image"

    def test_image_webp(self):
        assert _validate("image/webp", 1000) == "image"

    def test_image_gif(self):
        assert _validate("image/gif", 1000) == "image"

    def test_image_bmp(self):
        assert _validate("image/bmp", 1000) == "image"

    def test_image_too_large(self):
        from fastapi import HTTPException

        with pytest.raises(HTTPException):
            _validate("image/png", 11 * 1024 * 1024)

    def test_dataset_csv_is_document(self):
        """CSV 是常见数据集格式：按 document 入库才能走索引闭环。"""
        assert _validate("text/csv", 1000) == "document"

    def test_dataset_xlsx_is_document(self):
        ct = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        assert _validate(ct, 1000) == "document"

    def test_binary_ms_excel_is_document(self):
        """.xls（BIFF/OLE 复合文档） 按 document 接收以走完整索引闭环。"""
        assert _validate("application/vnd.ms-excel", 1000) == "document"

    def test_doc_pdf(self):
        assert _validate("application/pdf", 1000) == "document"

    def test_doc_text(self):
        assert _validate("text/plain", 1000) == "document"

    def test_doc_markdown(self):
        assert _validate("text/markdown", 1000) == "document"

    def test_doc_html(self):
        assert _validate("text/html", 1000) == "document"

    def test_doc_word(self):
        assert _validate("application/msword", 1000) == "document"

    def test_doc_docx(self):
        ct = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        assert _validate(ct, 1000) == "document"

    def test_doc_ppt(self):
        assert _validate("application/vnd.ms-powerpoint", 1000) == "document"

    def test_doc_pptx(self):
        ct = "application/vnd.openxmlformats-officedocument.presentationml.presentation"
        assert _validate(ct, 1000) == "document"

    def test_doc_too_large(self):
        from fastapi import HTTPException

        # 文档上限已对齐导入向导（50 MB），见 docs/knowledge_import_wizard_plan.md
        with pytest.raises(HTTPException):
            _validate("application/pdf", 51 * 1024 * 1024)

    def test_doc_limit_allows_50mb(self):
        assert _validate("application/pdf", 50 * 1024 * 1024) == "document"

    def test_notebook_supported(self):
        assert _validate("application/x-ipynb+json", 1000) == "document"

    def test_unsupported_type(self):
        from fastapi import HTTPException

        with pytest.raises(HTTPException):
            _validate("application/x-executable", 1000)


class TestSanitizeTags:
    def test_basic(self):
        assert _sanitize_tags(["API", "部署"]) == ["api", "部署"]

    def test_dedup(self):
        assert _sanitize_tags(["api", "API", "Api"]) == ["api"]

    def test_max_20(self):
        tags = [f"tag{i}" for i in range(30)]
        assert len(_sanitize_tags(tags)) == 20

    def test_truncate_long_tag(self):
        result = _sanitize_tags(["a" * 100])
        assert len(result[0]) == 32

    def test_empty_string_filtered(self):
        assert _sanitize_tags(["", "  ", "valid"]) == ["valid"]

    def test_empty_input(self):
        assert _sanitize_tags([]) == []


class TestCandidateImportUrls:
    def test_google_doc(self):
        url = "https://docs.google.com/document/d/ABC123/edit"
        candidates = _candidate_import_urls(url)
        assert any("export?format=docx" in c for c in candidates)
        assert any("export?format=pdf" in c for c in candidates)
        assert url in candidates

    def test_google_sheet(self):
        url = "https://docs.google.com/spreadsheets/d/XYZ789/edit"
        candidates = _candidate_import_urls(url)
        assert any("export?format=xlsx" in c for c in candidates)
        assert any("export?format=pdf" in c for c in candidates)

    def test_google_slides(self):
        url = "https://docs.google.com/presentation/d/SLD456/edit"
        candidates = _candidate_import_urls(url)
        assert any("export?format=pptx" in c for c in candidates)
        assert any("export?format=pdf" for c in candidates)

    def test_google_drive_file(self):
        url = "https://drive.google.com/file/d/FILE789/view"
        candidates = _candidate_import_urls(url)
        assert any("uc?export=download" in c for c in candidates)

    def test_non_google_returns_original(self):
        url = "https://example.com/file.pdf"
        candidates = _candidate_import_urls(url)
        assert candidates == [url]

    def test_dedup(self):
        url = "https://example.com/file.pdf"
        candidates = _candidate_import_urls(url)
        assert len(candidates) == len(set(candidates))


# ── 路由端点 ────────────────────────────────────────────────────


class TestGetKnowledgeItemContent:
    async def test_image_returns_empty(self, client):
        knowledge_item = _fake_knowledge_item(knowledge_item_type="image")
        with (
            patch("routers.knowledge_items.get_knowledge_item_for_user", return_value=knowledge_item),
            patch("pathlib.Path.exists", return_value=True),
        ):
            resp = client.get("/api/knowledge-items/a1/content")
        assert resp.status_code == 200
        assert resp.json()["content"] == ""
        assert resp.json()["knowledgeItemType"] == "image"

    async def test_knowledge_item_not_found(self, client):
        with patch("routers.knowledge_items.get_knowledge_item_for_user", return_value=None):
            resp = client.get("/api/knowledge-items/a1/content")
        assert resp.status_code == 404

    async def test_file_not_on_disk(self, client):
        knowledge_item = _fake_knowledge_item(storage_path="/nonexistent/path.pdf")
        with patch("routers.knowledge_items.get_knowledge_item_for_user", return_value=knowledge_item):
            resp = client.get("/api/knowledge-items/a1/content")
        assert resp.status_code == 404

    async def test_text_content(self, client):
        knowledge_item = _fake_knowledge_item(knowledge_item_type="document", storage_path="/tmp/doc.pdf")
        with (
            patch("routers.knowledge_items.get_knowledge_item_for_user", return_value=knowledge_item),
            patch("pathlib.Path.exists", return_value=True),
            patch("rag.rag_parsing.extract_text", return_value="hello world"),
        ):
            resp = client.get("/api/knowledge-items/a1/content")
        assert resp.status_code == 200
        assert resp.json()["content"] == "hello world"
        assert resp.json()["truncated"] is False

    async def test_text_truncated_at_20k(self, client):
        knowledge_item = _fake_knowledge_item(knowledge_item_type="document", storage_path="/tmp/doc.pdf")
        long_text = "x" * 25000
        with (
            patch("routers.knowledge_items.get_knowledge_item_for_user", return_value=knowledge_item),
            patch("pathlib.Path.exists", return_value=True),
            patch("rag.rag_parsing.extract_text", return_value=long_text),
        ):
            resp = client.get("/api/knowledge-items/a1/content")
        assert resp.status_code == 200
        assert resp.json()["truncated"] is True
        assert len(resp.json()["content"]) == 20000

    async def test_extract_failure_returns_500(self, client):
        knowledge_item = _fake_knowledge_item(knowledge_item_type="document", storage_path="/tmp/doc.pdf")
        with (
            patch("routers.knowledge_items.get_knowledge_item_for_user", return_value=knowledge_item),
            patch("pathlib.Path.exists", return_value=True),
            patch("rag.rag_parsing.extract_text", side_effect=Exception("parse error")),
        ):
            resp = client.get("/api/knowledge-items/a1/content")
        assert resp.status_code == 500


class TestGetKnowledgeItemProgress:
    async def test_no_progress(self, client):
        knowledge_item = _fake_knowledge_item()
        with (
            patch("routers.knowledge_items.get_knowledge_item_for_user", return_value=knowledge_item),
            patch(
                "repository.index_progress.get_index_progress",
                new_callable=AsyncMock,
                return_value=None,
            ),
        ):
            resp = client.get("/api/knowledge-items/a1/progress")
        assert resp.status_code == 200
        assert resp.json() == {"stage": None}

    async def test_with_progress(self, client):
        knowledge_item = _fake_knowledge_item()
        with (
            patch("routers.knowledge_items.get_knowledge_item_for_user", return_value=knowledge_item),
            patch(
                "repository.index_progress.get_index_progress",
                new_callable=AsyncMock,
                return_value={"stage": "chunking", "progress": 50},
            ),
        ):
            resp = client.get("/api/knowledge-items/a1/progress")
        assert resp.status_code == 200
        assert resp.json()["stage"] == "chunking"

    async def test_knowledge_item_not_found(self, client):
        with patch("routers.knowledge_items.get_knowledge_item_for_user", return_value=None):
            resp = client.get("/api/knowledge-items/a1/progress")
        assert resp.status_code == 404


class TestGetKnowledgeItemProgressBatch:
    async def test_returns_only_owned_progress(self, client):
        with (
            patch(
                "routers.knowledge_items.list_owned_knowledge_item_ids",
                new_callable=AsyncMock,
                return_value=["a1", "a2"],
            ),
            patch(
                "repository.index_progress.get_index_progress_batch",
                new_callable=AsyncMock,
                return_value={"a1": {"stage": "embedding", "percentage": 60}},
            ),
        ):
            resp = client.get("/api/knowledge-items/progress/batch?ids=a1,a2,a3")

        assert resp.status_code == 200
        assert resp.json() == {
            "progress": {
                "a1": {"stage": "embedding", "percentage": 60},
                "a2": {"stage": None},
            }
        }

    async def test_empty_ids_returns_empty_map(self, client):
        resp = client.get("/api/knowledge-items/progress/batch")
        assert resp.status_code == 200
        assert resp.json() == {"progress": {}}


class TestTouchKnowledgeItem:
    async def test_touch_increments(self, client):
        knowledge_item = _fake_knowledge_item(usage_count=5)
        updated_knowledge_item = _fake_knowledge_item(usage_count=6)
        with (
            patch("routers.knowledge_items.get_knowledge_item_for_user", side_effect=[knowledge_item, updated_knowledge_item]),
            patch(
                "repository.knowledge_items.increment_knowledge_item_usage",
                new_callable=AsyncMock,
            ),
            patch("routers.knowledge_items._chunk_counts_for", new_callable=AsyncMock, return_value={}),
        ):
            resp = client.post("/api/knowledge-items/a1/touch")
        assert resp.status_code == 200

    async def test_touch_knowledge_item_not_found(self, client):
        with patch("routers.knowledge_items.get_knowledge_item_for_user", return_value=None):
            resp = client.post("/api/knowledge-items/a1/touch")
        assert resp.status_code == 404


class TestRetryIndexKnowledgeItem:
    async def test_retry_no_kb(self, client):
        knowledge_item = _fake_knowledge_item(knowledge_base_id=None)
        with patch("routers.knowledge_items.get_knowledge_item_for_user", return_value=knowledge_item):
            resp = client.post("/api/knowledge-items/a1/retry-index")
        assert resp.status_code == 400

    async def test_retry_not_document(self, client):
        knowledge_item = _fake_knowledge_item(knowledge_item_type="image", knowledge_base_id="kb1")
        with patch("routers.knowledge_items.get_knowledge_item_for_user", return_value=knowledge_item):
            resp = client.post("/api/knowledge-items/a1/retry-index")
        assert resp.status_code == 400

    async def test_retry_knowledge_item_not_found(self, client):
        with patch("routers.knowledge_items.get_knowledge_item_for_user", return_value=None):
            resp = client.post("/api/knowledge-items/a1/retry-index")
        assert resp.status_code == 404

    async def test_retry_success(self, client):
        knowledge_item = _fake_knowledge_item(knowledge_base_id="kb1")
        with (
            patch("routers.knowledge_items.get_knowledge_item_for_user", return_value=knowledge_item),
            patch(
                "repository.knowledge_items.set_knowledge_item_index_result",
                new_callable=AsyncMock,
            ),
            patch(
                "tasks.registry.index_knowledge_item",
            ) as mock_task,
        ):
            mock_task.delay = MagicMock()
            resp = client.post("/api/knowledge-items/a1/retry-index")
        assert resp.status_code == 200
        assert resp.json()["retrying"] is True
        mock_task.delay.assert_called_once_with("a1", "admin-login")


class TestGetKnowledgeItemFile:
    async def test_file_not_found(self, client):
        knowledge_item = _fake_knowledge_item(storage_path="/nonexistent.pdf")
        with patch("routers.knowledge_items.get_knowledge_item_for_user", return_value=knowledge_item):
            resp = client.get("/api/knowledge-items/a1/file")
        assert resp.status_code == 404

    async def test_knowledge_item_not_found(self, client):
        with patch("routers.knowledge_items.get_knowledge_item_for_user", return_value=None):
            resp = client.get("/api/knowledge-items/a1/file")
        assert resp.status_code == 404

    async def test_pdf_inline_allows_browser_preview(self, client, tmp_path):
        path = tmp_path / "doc.pdf"
        path.write_bytes(b"%PDF-1.7")
        item = _fake_knowledge_item(storage_path=str(path))
        with patch("routers.knowledge_items.get_knowledge_item_for_user", return_value=item):
            resp = client.get("/api/knowledge-items/a1/file?inline=1")
        assert resp.status_code == 200
        assert resp.headers["content-type"].startswith("application/pdf")
        assert resp.headers["content-disposition"].startswith("inline")

    async def test_default_stays_attachment(self, client, tmp_path):
        path = tmp_path / "doc.pdf"
        path.write_bytes(b"%PDF-1.7")
        item = _fake_knowledge_item(storage_path=str(path))
        with patch("routers.knowledge_items.get_knowledge_item_for_user", return_value=item):
            resp = client.get("/api/knowledge-items/a1/file")
        assert resp.status_code == 200
        assert resp.headers["content-disposition"].startswith("attachment")

    async def test_non_renderable_type_ignores_inline(self, client, tmp_path):
        path = tmp_path / "report.docx"
        path.write_bytes(b"PK\x03\x04")
        item = _fake_knowledge_item(name="report.docx", storage_path=str(path))
        with patch("routers.knowledge_items.get_knowledge_item_for_user", return_value=item):
            resp = client.get("/api/knowledge-items/a1/file?inline=1")
        assert resp.status_code == 200
        assert resp.headers["content-disposition"].startswith("attachment")


# ── 数据预览（导入向导第 3 步）─────────────────────────────────────


class TestParsePreview:
    """POST /api/knowledge-items/{id}/parse-preview —— 只解析分块，不写向量。"""

    def _doc(self, tmp_path, text: str, **overrides):
        path = tmp_path / "doc.md"
        path.write_text(text, encoding="utf-8")
        return _fake_knowledge_item(storage_path=str(path), **overrides)

    def test_returns_chunks_with_meta(self, client, tmp_path):
        knowledge_item = self._doc(
            tmp_path, "## 节一\n" + "内容\n" * 50, knowledge_base_id="kb1"
        )
        kb = SimpleNamespace(parser_config={"chunk_condition": "force", "chunk_size": 50})
        with (
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                return_value=knowledge_item,
            ),
            patch("repository.knowledge_bases.get_kb", new_callable=AsyncMock, return_value=kb),
        ):
            resp = client.post("/api/knowledge-items/a1/parse-preview", json={"limit": 3})
        assert resp.status_code == 200
        payload = resp.json()
        assert payload["total"] >= 1
        assert len(payload["chunks"]) <= 3
        assert payload["truncated"] is (payload["total"] > 3)
        assert payload["chunkCondition"] == "force"
        assert payload["chunks"][0]["text"]

    def test_not_found(self, client):
        with patch("routers.knowledge_items.get_knowledge_item_for_user", return_value=None):
            resp = client.post("/api/knowledge-items/a1/parse-preview", json={})
        assert resp.status_code == 404

    def test_only_documents(self, client, tmp_path):
        knowledge_item = self._doc(tmp_path, "x", knowledge_item_type="image")
        with patch(
            "routers.knowledge_items.get_knowledge_item_for_user",
            return_value=knowledge_item,
        ):
            resp = client.post("/api/knowledge-items/a1/parse-preview", json={})
        assert resp.status_code == 400

    def test_empty_text_hints_pdf_enhance(self, client, tmp_path):
        knowledge_item = self._doc(tmp_path, "   ")
        with patch(
            "routers.knowledge_items.get_knowledge_item_for_user",
            return_value=knowledge_item,
        ):
            resp = client.post("/api/knowledge-items/a1/parse-preview", json={})
        assert resp.status_code == 400
        assert "PDF 增强解析" in resp.json()["detail"]["error"]["message"]

    def test_pdf_garbled_uses_ocr_and_succeeds(self, client, tmp_path):
        path = tmp_path / "scan.pdf"
        path.write_bytes(b"%PDF-1.4\n")
        knowledge_item = _fake_knowledge_item(storage_path=str(path))
        with (
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                return_value=knowledge_item,
            ),
            patch("rag.rag_parsing.extract_text", return_value="锟斤拷锟斤拷"),
            patch(
                "rag.rag_ocr.ocr_pdf",
                new_callable=AsyncMock,
                return_value="[第 1 页]\nOCR 正常内容 ABC",
            ),
        ):
            resp = client.post("/api/knowledge-items/a1/parse-preview", json={})
        assert resp.status_code == 200
        assert "OCR 正常内容" in resp.json()["chunks"][0]["text"]

    def test_pdf_garbled_without_ocr_returns_clear_error(self, client, tmp_path):
        path = tmp_path / "scan.pdf"
        path.write_bytes(b"%PDF-1.4\n")
        knowledge_item = _fake_knowledge_item(storage_path=str(path))
        with (
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                return_value=knowledge_item,
            ),
            patch("rag.rag_parsing.extract_text", return_value="锟斤拷锟斤拷"),
            patch(
                "rag.rag_ocr.ocr_pdf",
                new_callable=AsyncMock,
                side_effect=RuntimeError("no ocr model"),
            ),
        ):
            resp = client.post("/api/knowledge-items/a1/parse-preview", json={})
        assert resp.status_code == 400
        assert "乱码" in resp.json()["detail"]["error"]["message"]

    def test_body_overrides_beat_kb_config(self, client, tmp_path):
        """未保存的参数也要能预览——否则预览与刚改的设置不一致。"""
        knowledge_item = self._doc(tmp_path, "内容" * 3000, knowledge_base_id="kb1")
        kb = SimpleNamespace(parser_config={"chunk_condition": "length", "chunk_length_threshold": 99999})
        with (
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                return_value=knowledge_item,
            ),
            patch("repository.knowledge_bases.get_kb", new_callable=AsyncMock, return_value=kb),
        ):
            # KB 配置判定「不分块」→ 整篇一块
            plain = client.post("/api/knowledge-items/a1/parse-preview", json={}).json()
            # 请求体强制分块 → 多块
            forced = client.post(
                "/api/knowledge-items/a1/parse-preview",
                json={"chunkCondition": "force", "chunkSize": 100, "limit": 50},
            ).json()
        assert plain["total"] == 1
        assert forced["total"] > 1
        assert forced["chunks"][0]["length"] > 0

    def test_unsplit_chunk_marked(self, client, tmp_path):
        knowledge_item = self._doc(tmp_path, "短内容")
        with patch(
            "routers.knowledge_items.get_knowledge_item_for_user",
            return_value=knowledge_item,
        ):
            payload = client.post("/api/knowledge-items/a1/parse-preview", json={}).json()
        assert payload["total"] == 1
        assert payload["chunks"][0]["metadata"]["unsplit"] is True

    def test_extract_exception_returns_business_error(self, client, tmp_path):
        knowledge_item = self._doc(tmp_path, "正文")
        with (
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                return_value=knowledge_item,
            ),
            patch(
                "rag.rag_parsing.extract_text",
                side_effect=RuntimeError("pdf broken"),
            ),
        ):
            resp = client.post("/api/knowledge-items/a1/parse-preview", json={})
        assert resp.status_code == 400
        assert "文档解析失败" in resp.json()["detail"]["error"]["message"]

    def test_build_chunks_exception_returns_business_error(self, client, tmp_path):
        knowledge_item = self._doc(tmp_path, "正文内容")
        with (
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                return_value=knowledge_item,
            ),
            patch(
                "rag.rag_index_config.build_chunks",
                side_effect=RuntimeError("chunk broken"),
            ),
        ):
            resp = client.post("/api/knowledge-items/a1/parse-preview", json={})
        assert resp.status_code == 400
        assert "文档分块失败" in resp.json()["detail"]["error"]["message"]



class TestFetchPublicContentTypeFallback:
    async def test_octet_stream_infers_binary_office_from_url(self):
        response = SimpleNamespace(
            content=b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1rest",
            headers={"content-type": "application/octet-stream"},
            url="https://example.com/files/report.doc?download=1",
        )
        with patch(
            "routers.knowledge_items.safe_async_request",
            new_callable=AsyncMock,
            return_value=response,
        ):
            content, content_type = await _fetch_public(
                response.url, timeout=5
            )
        assert content.startswith(b"\xd0\xcf\x11\xe0")
        assert content_type == "application/msword"
