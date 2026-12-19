"""导入→预览→索引路由链路缺口回归。"""

import io
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException
from routers.knowledge_items import (
    ParsePreviewIn,
    _embed_for_knowledge_item,
    _fetch_public,
    import_knowledge_item_from_url,
    index_knowledge_item,
    preview_knowledge_item_parse,
    retry_index_knowledge_item,
    upload_knowledge_item,
)
from starlette.datastructures import Headers, UploadFile

pytestmark = pytest.mark.unit

_REQUEST = SimpleNamespace()


def _upload(filename: str, content: bytes, content_type: str) -> UploadFile:
    return UploadFile(
        file=io.BytesIO(content),
        filename=filename,
        headers=Headers({"content-type": content_type}),
    )


def _error_message(exc: HTTPException) -> str:
    assert isinstance(exc.detail, dict)
    return exc.detail["error"]["message"]


def _item(**overrides) -> SimpleNamespace:
    defaults = dict(
        id="a1",
        user_id="u1",
        name="doc.md",
        knowledge_item_type="document",
        format="md",
        indexed=False,
        index_error=None,
        knowledge_base_id="kb1",
        source="upload",
        source_ref=None,
        tags=[],
        created_at=None,
        updated_at=None,
        usage_count=0,
        size_bytes=10,
        storage_path="/tmp/doc.md",
        parse_config=None,
    )
    defaults.update(overrides)
    return SimpleNamespace(**defaults)


class TestUploadHardening:
    @pytest.mark.asyncio
    async def test_rejects_pdf_with_wrong_magic(self, tmp_path):
        created = AsyncMock()
        with (
            patch("routers.knowledge_items.get_user_id", return_value="u1"),
            patch("routers.knowledge_items.KNOWLEDGE_ITEM_DIR", tmp_path),
            patch("routers.knowledge_items.create_knowledge_item", created),
        ):
            with pytest.raises(HTTPException) as exc:
                await upload_knowledge_item(
                    _REQUEST,
                    file=_upload("fake.pdf", b"not a real pdf", "application/pdf"),
                    name=None,
                    knowledge_base_id=None,
                )
        assert exc.value.status_code == 400
        assert "文件内容与文件类型不符" in _error_message(exc.value)
        created.assert_not_awaited()
        assert list(tmp_path.iterdir()) == []

    @pytest.mark.asyncio
    async def test_rejects_oversized_upload_and_cleans_temp_file(self, tmp_path, monkeypatch):
        created = AsyncMock()
        monkeypatch.setattr("routers.knowledge_items._MAX_DOC_MB", 0.0001)
        with (
            patch("routers.knowledge_items.get_user_id", return_value="u1"),
            patch("routers.knowledge_items.KNOWLEDGE_ITEM_DIR", tmp_path),
            patch("routers.knowledge_items.create_knowledge_item", created),
        ):
            with pytest.raises(HTTPException) as exc:
                await upload_knowledge_item(
                    _REQUEST,
                    file=_upload("big.csv", b"a,b\n" + b"x" * 300, "text/csv"),
                    name=None,
                    knowledge_base_id=None,
                )
        assert exc.value.status_code == 413
        created.assert_not_awaited()
        assert list(tmp_path.iterdir()) == []


    @pytest.mark.asyncio
    async def test_accepts_valid_ipynb_json(self, tmp_path):
        """ipynb 是 JSON 文本而非 OOXML 压缩包，不得被魔数校验误拒。"""
        created = AsyncMock(
            return_value=_item(id="ki-new", name="n.ipynb", format="ipynb", size_bytes=14)
        )
        with (
            patch("routers.knowledge_items.get_user_id", return_value="u1"),
            patch("routers.knowledge_items.KNOWLEDGE_ITEM_DIR", tmp_path),
            patch("routers.knowledge_items.create_knowledge_item", created),
        ):
            await upload_knowledge_item(
                _REQUEST,
                file=_upload(
                    "n.ipynb", b'{"cells": []}', "application/x-ipynb+json"
                ),
                name=None,
                knowledge_base_id=None,
            )
        assert created.await_args.kwargs["format"] == "ipynb"


class TestUrlHardening:
    @pytest.mark.asyncio
    async def test_fetch_public_passes_download_limit(self):
        response = SimpleNamespace(
            content=b"%PDF-1.4 abc",
            headers={"content-type": "application/pdf"},
            url="https://example.com/a.pdf",
        )
        with patch(
            "routers.knowledge_items.safe_async_request",
            AsyncMock(return_value=response),
        ) as request:
            content, content_type = await _fetch_public("https://example.com/a.pdf", 30)
        assert content == b"%PDF-1.4 abc"
        assert content_type == "application/pdf"
        assert request.await_args.kwargs["max_bytes"] > 0

    @pytest.mark.asyncio
    async def test_fetch_public_maps_too_large_to_413(self):
        from core.infra.safe_http import ResponseTooLargeError

        with patch(
            "routers.knowledge_items.safe_async_request",
            AsyncMock(side_effect=ResponseTooLargeError("too big")),
        ):
            with pytest.raises(HTTPException) as exc:
                await _fetch_public("https://example.com/big.pdf", 30)
        assert exc.value.status_code == 413
        assert "大小限制" in _error_message(exc.value)

    @pytest.mark.asyncio
    async def test_url_import_rejects_mismatched_magic(self):
        response = SimpleNamespace(
            content=b"not a real pdf",
            headers={"content-type": "application/pdf"},
            url="https://example.com/a.pdf",
        )
        created = AsyncMock()
        with (
            patch("routers.knowledge_items.get_user_id", return_value="u1"),
            patch(
                "routers.knowledge_items.safe_async_request",
                AsyncMock(return_value=response),
            ),
            patch("routers.knowledge_items.create_knowledge_item", created),
        ):
            with pytest.raises(HTTPException) as exc:
                await import_knowledge_item_from_url(
                    SimpleNamespace(url="https://example.com/a.pdf", name=None, knowledge_base_id=None),
                    _REQUEST,
                )
        assert exc.value.status_code == 400
        assert "文件内容与文件类型不符" in _error_message(exc.value)
        created.assert_not_awaited()


class TestPreviewHardening:
    @pytest.mark.asyncio
    async def test_explicit_pdf_enhanced_ocr_failure_returns_400(self, tmp_path):
        pdf = tmp_path / "scan.pdf"
        pdf.write_bytes(b"%PDF-1.4\n")
        item = _item(storage_path=str(pdf), knowledge_base_id=None)
        with (
            patch("routers.knowledge_items.get_user_id", return_value="u1"),
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                AsyncMock(return_value=item),
            ),
            patch("rag.rag_parsing.extract_text", return_value="正常文本层内容"),
            patch("rag.rag_parsing.text_looks_garbled", return_value=False),
            patch(
                "rag.rag_ocr.ocr_pdf",
                AsyncMock(side_effect=RuntimeError("OCR 模型未配置")),
            ),
        ):
            with pytest.raises(HTTPException) as exc:
                await preview_knowledge_item_parse(
                    "a1", _REQUEST, ParsePreviewIn(pdf_enhanced_parsing=True)
                )
        assert exc.value.status_code == 400
        message = _error_message(exc.value)
        assert "PDF 增强解析失败" in message
        assert "OCR 模型未配置" in message

    @pytest.mark.asyncio
    async def test_chunk_truncation_returns_400(self, tmp_path):
        path = tmp_path / "doc.md"
        path.write_text("正文", encoding="utf-8")
        item = _item(storage_path=str(path), knowledge_base_id=None)

        def _fake_build(text, plan, session_id, stats=None):
            if stats is not None:
                stats["truncated"] = True
                stats["max_chunks"] = 2000
            return []

        with (
            patch("routers.knowledge_items.get_user_id", return_value="u1"),
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                AsyncMock(return_value=item),
            ),
            patch("rag.rag_parsing.extract_text", return_value="正文"),
            patch("rag.rag_index_config.build_chunks", side_effect=_fake_build),
        ):
            with pytest.raises(HTTPException) as exc:
                await preview_knowledge_item_parse("a1", _REQUEST, ParsePreviewIn())
        assert exc.value.status_code == 400
        assert "分块数量超过上限 2000" in _error_message(exc.value)


class TestEmbeddingConfigStrictness:
    @pytest.mark.asyncio
    async def test_embedding_does_not_substitute_hardcoded_model(self):
        item = _item()
        provider_cls = MagicMock()
        provider = MagicMock()
        provider.model = ""
        provider.embed = AsyncMock(return_value=[[0.1]])
        provider_cls.return_value = provider
        with (
            patch("repository.knowledge_bases.get_kb", AsyncMock(return_value=object())),
            patch(
                "repository.keys.get_embedding_config",
                AsyncMock(return_value={"api_key": "k", "base_url": "https://x", "model": ""}),
            ),
            patch("rag.rag_embedding.EmbeddingProvider", provider_cls),
        ):
            await _embed_for_knowledge_item(item, ["hello"])
        assert provider_cls.call_args.kwargs["model"] == ""


class TestEnqueueCompensation:
    @pytest.mark.asyncio
    async def test_index_enqueue_failure_returns_500_and_restores_state(self):
        item = _item()
        task = MagicMock()
        task.delay.side_effect = RuntimeError("broker down")
        snapshot = {
            "index_error": "旧错误",
            "index_retry_count": 2,
            "index_next_retry_at": None,
        }
        prepare = AsyncMock(return_value=snapshot)
        restore = AsyncMock()
        with (
            patch("routers.knowledge_items.get_user_id", return_value="u1"),
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                AsyncMock(return_value=item),
            ),
            patch("tasks.registry.index_knowledge_item", task),
            patch(
                "repository.knowledge_items.prepare_knowledge_item_index_retry",
                prepare,
            ),
            patch(
                "repository.knowledge_items.restore_knowledge_item_index_retry",
                restore,
            ),
        ):
            with pytest.raises(HTTPException) as exc:
                await index_knowledge_item("a1", _REQUEST, None)
        assert exc.value.status_code == 500
        assert "索引任务排队失败" in _error_message(exc.value)
        prepare.assert_awaited_once_with("a1")
        restore.assert_awaited_once_with("a1", snapshot)

    @pytest.mark.asyncio
    async def test_retry_enqueue_failure_restores_previous_error(self):
        item = _item(indexed=False, index_error="旧错误")
        task = MagicMock()
        task.delay.side_effect = RuntimeError("broker down")
        snapshot = {
            "index_error": "旧错误",
            "index_retry_count": 3,
            "index_next_retry_at": None,
        }
        prepare = AsyncMock(return_value=snapshot)
        restore = AsyncMock()
        with (
            patch("routers.knowledge_items.get_user_id", return_value="u1"),
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                AsyncMock(return_value=item),
            ),
            patch("tasks.registry.index_knowledge_item", task),
            patch(
                "repository.knowledge_items.prepare_knowledge_item_index_retry",
                prepare,
            ),
            patch(
                "repository.knowledge_items.restore_knowledge_item_index_retry",
                restore,
            ),
        ):
            with pytest.raises(HTTPException) as exc:
                await retry_index_knowledge_item("a1", _REQUEST)
        assert exc.value.status_code == 500
        assert "索引任务排队失败" in _error_message(exc.value)
        prepare.assert_awaited_once_with("a1")
        restore.assert_awaited_once_with("a1", snapshot)

    @pytest.mark.asyncio
    async def test_retry_success_prepares_state_before_enqueue(self):
        item = _item(indexed=False, index_error="旧错误")
        task = MagicMock()
        task.delay.return_value = SimpleNamespace(id="task-1")
        prepare = AsyncMock(return_value={"index_error": "旧错误"})
        restore = AsyncMock()
        with (
            patch("routers.knowledge_items.get_user_id", return_value="u1"),
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                AsyncMock(return_value=item),
            ),
            patch("tasks.registry.index_knowledge_item", task),
            patch(
                "repository.knowledge_items.prepare_knowledge_item_index_retry",
                prepare,
            ),
            patch(
                "repository.knowledge_items.restore_knowledge_item_index_retry",
                restore,
            ),
        ):
            result = await retry_index_knowledge_item("a1", _REQUEST)
        assert result == {"retrying": True}
        prepare.assert_awaited_once_with("a1")
        task.delay.assert_called_once_with("a1", "u1")
        restore.assert_not_awaited()


class TestParseObservabilityAndImageIndex:
    @pytest.mark.asyncio
    async def test_preview_returns_parse_engine(self, tmp_path):
        path = tmp_path / "doc.md"
        path.write_text("正文内容", encoding="utf-8")
        item = _item(storage_path=str(path), knowledge_base_id=None)
        with (
            patch("routers.knowledge_items.get_user_id", return_value="u1"),
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                AsyncMock(return_value=item),
            ),
        ):
            payload = await preview_knowledge_item_parse(
                "a1", _REQUEST, ParsePreviewIn()
            )
        assert payload["parseEngine"] == "text"
        assert payload["chunks"][0]["metadata"]["parse_engine"] == "text"

    @pytest.mark.asyncio
    async def test_preview_image_index_failure_returns_400_with_reason(self, tmp_path):
        import zipfile

        path = tmp_path / "with-image.docx"
        w_ns = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
        with zipfile.ZipFile(path, "w") as zf:
            zf.writestr(
                "word/document.xml",
                f'<w:document xmlns:w="{w_ns}"><w:body>'
                "<w:p><w:r><w:t>正文</w:t></w:r></w:p></w:body></w:document>",
            )
            zf.writestr("word/media/image1.png", b"\x89PNG\r\n\x1a\n")
        item = _item(
            name="with-image.docx",
            format="docx",
            storage_path=str(path),
            knowledge_base_id=None,
        )
        with (
            patch("routers.knowledge_items.get_user_id", return_value="u1"),
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                AsyncMock(return_value=item),
            ),
            patch("rag.rag_ocr.resolve_ocr_config", AsyncMock(return_value=None)),
        ):
            with pytest.raises(HTTPException) as exc:
                await preview_knowledge_item_parse(
                    "a1", _REQUEST, ParsePreviewIn(image_index=True)
                )
        assert exc.value.status_code == 400
        message = _error_message(exc.value)
        assert "图片自动索引" in message
        assert "OCR 模型" in message
