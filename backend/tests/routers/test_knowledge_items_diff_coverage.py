"""改动行覆盖补齐：重命名分支、删除清理、PDF 内容 OCR、知识库名称校验。"""

from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

pytestmark = pytest.mark.unit


def _fake_item(**overrides) -> SimpleNamespace:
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
    )
    defaults.update(overrides)
    return SimpleNamespace(**defaults)


def _patch_store():
    store = MagicMock()
    store.clear_knowledge_item = AsyncMock()
    store.sync_knowledge_item_name = AsyncMock()
    return patch("rag.rag_store.PgVectorStore", return_value=store), store


# ── 重命名：扩展名守恒的三个分支 ──────────────────────────────


class TestRenameBranches:
    def test_strips_duplicated_extension(self, client):
        item = _fake_item(name="doc.pdf")
        patcher, _ = _patch_store()
        with (
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                return_value=item,
            ),
            patch(
                "routers.knowledge_items.update_knowledge_item_name",
                AsyncMock(return_value=_fake_item(name="周报.pdf")),
            ) as update,
            patcher,
        ):
            resp = client.put("/api/knowledge-items/a1", params={"name": "周报.pdf"})
        assert resp.status_code == 200
        assert update.await_args.args[2] == "周报.pdf"

    def test_rejects_extension_only_name(self, client):
        item = _fake_item(name="doc.pdf")
        with (
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                return_value=item,
            ),
            patch(
                "routers.knowledge_items.update_knowledge_item_name", AsyncMock()
            ) as update,
        ):
            resp = client.put("/api/knowledge-items/a1", params={"name": ".pdf"})
        assert resp.status_code == 400
        update.assert_not_awaited()

    def test_item_without_extension_keeps_raw_name(self, client):
        item = _fake_item(name="README")
        patcher, _ = _patch_store()
        with (
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                return_value=item,
            ),
            patch(
                "routers.knowledge_items.update_knowledge_item_name",
                AsyncMock(return_value=_fake_item(name="新版说明")),
            ) as update,
            patcher,
        ):
            resp = client.put(
                "/api/knowledge-items/a1", params={"name": "新版说明"}
            )
        assert resp.status_code == 200
        assert update.await_args.args[2] == "新版说明"


# ── 删除：两次清向量 + 文件卸载 ──────────────────────────────


class TestDeleteKnowledgeItem:
    def test_delete_clears_vectors_twice_and_unlinks(self, client, tmp_path):
        storage = tmp_path / "doc.pdf"
        storage.write_bytes(b"%PDF-1.7")
        item = _fake_item(storage_path=str(storage))
        patcher, store = _patch_store()
        with (
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                return_value=item,
            ),
            patch(
                "routers.knowledge_items.delete_knowledge_item",
                AsyncMock(return_value=str(storage)),
            ),
            patcher,
        ):
            resp = client.delete("/api/knowledge-items/a1")
        assert resp.status_code == 200
        assert resp.json() == {"deleted": True}
        assert store.clear_knowledge_item.await_count == 2
        assert not storage.exists()

    def test_final_clear_failure_does_not_block(self, client, tmp_path):
        storage = tmp_path / "doc.pdf"
        storage.write_bytes(b"x")
        item = _fake_item(storage_path=str(storage))
        patcher, store = _patch_store()
        store.clear_knowledge_item = AsyncMock(side_effect=[None, RuntimeError("boom")])
        with (
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                return_value=item,
            ),
            patch(
                "routers.knowledge_items.delete_knowledge_item",
                AsyncMock(return_value=str(storage)),
            ),
            patcher,
        ):
            resp = client.delete("/api/knowledge-items/a1")
        assert resp.status_code == 200

    def test_unlink_failure_is_logged(self, client, tmp_path):
        storage = tmp_path / "sub"
        storage.mkdir()
        item = _fake_item(storage_path=str(storage))
        patcher, _ = _patch_store()
        with (
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                return_value=item,
            ),
            patch(
                "routers.knowledge_items.delete_knowledge_item",
                AsyncMock(return_value=str(storage)),
            ),
            patcher,
        ):
            resp = client.delete("/api/knowledge-items/a1")
        assert resp.status_code == 200


# ── 内容预览：扫描件 PDF 走 OCR ─────────────────────────────


def _pdf_item() -> SimpleNamespace:
    return _fake_item(storage_path="/tmp/doc.pdf")


class TestContentOcrFallback:
    def test_empty_pdf_text_replaced_by_ocr(self, client):
        with (
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                return_value=_pdf_item(),
            ),
            patch("pathlib.Path.exists", return_value=True),
            patch("rag.rag_parsing.extract_text", return_value="   "),
            patch("rag.rag_parsing.text_looks_garbled", return_value=False),
            patch("rag.rag_ocr.ocr_pdf", AsyncMock(return_value="OCR 识别文本")),
        ):
            resp = client.get("/api/knowledge-items/a1/content")
        assert resp.status_code == 200
        assert resp.json()["content"] == "OCR 识别文本"

    def test_ocr_failure_falls_back_to_extracted_text(self, client):
        with (
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                return_value=_pdf_item(),
            ),
            patch("pathlib.Path.exists", return_value=True),
            patch("rag.rag_parsing.extract_text", return_value="原文片段"),
            patch("rag.rag_parsing.text_looks_garbled", return_value=True),
            patch("rag.rag_ocr.ocr_pdf", AsyncMock(side_effect=RuntimeError("no model"))),
        ):
            resp = client.get("/api/knowledge-items/a1/content")
        assert resp.status_code == 200
        assert resp.json()["content"] == "原文片段"


# ── 知识库：名称必填 ────────────────────────────────────────


class TestKnowledgeBaseNameValidation:
    def test_create_rejects_blank_name(self, client):
        resp = client.post(
            "/api/knowledge-bases",
            json={"name": "   ", "embed_model": "bge-m3"},
        )
        assert resp.status_code == 400

    def test_update_rejects_blank_name(self, client):
        resp = client.put("/api/knowledge-bases/kb-1", json={"name": "   "})
        assert resp.status_code == 400
