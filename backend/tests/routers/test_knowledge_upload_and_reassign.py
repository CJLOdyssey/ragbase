"""上传原子归属 + 归属变更向量失效 的单元测试。"""

import io
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException
from routers.knowledge_bases import (
    AssignKBBatchIn,
    AssignKBIn,
    assign_knowledge_item_kb,
    assign_knowledge_items_kb_batch,
)
from routers.knowledge_items import upload_knowledge_item
from starlette.datastructures import Headers, UploadFile

pytestmark = pytest.mark.unit
FIXTURES = Path(__file__).resolve().parents[1] / "fixtures"


def _upload(filename: str, content: bytes, content_type: str) -> UploadFile:
    return UploadFile(
        file=io.BytesIO(content),
        filename=filename,
        headers=Headers({"content-type": content_type}),
    )


def _created_item(**overrides):
    defaults = dict(
        id="ki-new",
        user_id="u1",
        name="data.csv",
        knowledge_item_type="document",
        format="csv",
        size_bytes=7,
        usage_count=0,
        indexed=False,
        index_error=None,
        knowledge_base_id="kb-1",
        source="upload",
        source_ref=None,
        tags=[],
        created_at=None,
        updated_at=None,
    )
    defaults.update(overrides)
    return SimpleNamespace(**defaults)


def _existing_item(**overrides):
    defaults = dict(
        id="a1",
        user_id="u1",
        name="手册.pdf",
        knowledge_item_type="document",
        indexed=True,
        index_error=None,
        knowledge_base_id="kb-1",
    )
    defaults.update(overrides)
    return SimpleNamespace(**defaults)


class TestUploadAtomicAssign:
    @pytest.mark.asyncio
    async def test_upload_with_kb_assigns_in_same_request(self, tmp_path):
        """knowledge_base_id 随上传表单提交：CSV 按 document 入库且直接归属。"""
        created = AsyncMock(return_value=_created_item())
        with (
            patch("routers.knowledge_items.get_user_id", return_value="u1"),
            patch("routers.knowledge_items.KNOWLEDGE_ITEM_DIR", tmp_path),
            patch("repository.knowledge_bases.get_kb", AsyncMock(return_value=object())),
            patch("routers.knowledge_items.create_knowledge_item", created),
        ):
            result = await upload_knowledge_item(
                SimpleNamespace(),
                file=_upload("data.csv", b"a,b\n1,2", "text/csv"),
                name=None,
                knowledge_base_id="kb-1",
            )

        kwargs = created.await_args.kwargs
        assert kwargs["knowledge_item_type"] == "document"
        assert kwargs["knowledge_base_id"] == "kb-1"
        assert result.knowledge_base_id == "kb-1"
        assert result.knowledge_item_type == "document"

    @pytest.mark.asyncio
    async def test_upload_unknown_kb_rejected_before_writing(self, tmp_path):
        created = AsyncMock()
        with (
            patch("routers.knowledge_items.get_user_id", return_value="u1"),
            patch("routers.knowledge_items.KNOWLEDGE_ITEM_DIR", tmp_path),
            patch("repository.knowledge_bases.get_kb", AsyncMock(return_value=None)),
            patch("routers.knowledge_items.create_knowledge_item", created),
        ):
            with pytest.raises(HTTPException) as exc:
                await upload_knowledge_item(
                    SimpleNamespace(),
                    file=_upload("data.csv", b"a,b\n1,2", "text/csv"),
                    name=None,
                    knowledge_base_id="no-such-kb",
                )

        assert exc.value.status_code == 404
        created.assert_not_awaited()
        assert list(tmp_path.iterdir()) == []

    @pytest.mark.asyncio
    async def test_upload_accepts_legacy_xls(self, tmp_path):
        created = AsyncMock(
            return_value=_created_item(name="old.xls", format="xls", size_bytes=6)
        )
        with (
            patch("routers.knowledge_items.get_user_id", return_value="u1"),
            patch("routers.knowledge_items.KNOWLEDGE_ITEM_DIR", tmp_path),
            patch("routers.knowledge_items.create_knowledge_item", created),
        ):
            result = await upload_knowledge_item(
                SimpleNamespace(),
                file=_upload(
                    "old.xls",
                    (FIXTURES / "legacy_sample.xls").read_bytes(),
                    "application/vnd.ms-excel",
                ),
                name=None,
                knowledge_base_id=None,
            )
        kwargs = created.await_args.kwargs
        assert kwargs["knowledge_item_type"] == "document"
        assert kwargs["format"] == "xls"
        assert result.format == "xls"
        assert list(tmp_path.iterdir())

    @pytest.mark.asyncio
    async def test_upload_rejects_empty_and_corrupt_legacy_files(self, tmp_path):
        created = AsyncMock()
        with (
            patch("routers.knowledge_items.get_user_id", return_value="u1"),
            patch("routers.knowledge_items.KNOWLEDGE_ITEM_DIR", tmp_path),
            patch("routers.knowledge_items.create_knowledge_item", created),
        ):
            with pytest.raises(HTTPException) as empty_exc:
                await upload_knowledge_item(
                    SimpleNamespace(),
                    file=_upload("empty.docx", b"", "application/octet-stream"),
                    name=None,
                    knowledge_base_id=None,
                )
            assert empty_exc.value.status_code == 400
            with pytest.raises(HTTPException) as corrupt_exc:
                await upload_knowledge_item(
                    SimpleNamespace(),
                    file=_upload("broken.doc", b"not-an-ole-file", "application/msword"),
                    name=None,
                    knowledge_base_id=None,
                )
            assert corrupt_exc.value.status_code == 400
            assert "另存为 .docx" in str(corrupt_exc.value.detail)
        created.assert_not_awaited()
        assert list(tmp_path.iterdir()) == []


class TestAssignKbInvalidation:
    @pytest.mark.asyncio
    async def test_move_indexed_doc_to_another_kb_clears_and_requeues(self):
        item = _existing_item()
        store = MagicMock()
        store.clear_knowledge_items = AsyncMock()
        set_result = AsyncMock()
        task = MagicMock()
        with (
            patch("routers.knowledge_bases.get_user_id", return_value="u1"),
            patch(
                "routers.knowledge_bases.assign_knowledge_item_to_kb",
                AsyncMock(return_value=True),
            ),
            patch(
                "repository.knowledge_items.get_knowledge_item_for_user",
                AsyncMock(return_value=item),
            ),
            patch("repository.knowledge_items.set_knowledge_item_index_result", set_result),
            patch("rag.rag_store.PgVectorStore", return_value=store),
            patch("tasks.registry.index_knowledge_item", task),
        ):
            result = await assign_knowledge_item_kb(
                "a1", AssignKBIn(knowledge_base_id="kb-2"), SimpleNamespace()
            )

        assert result == {"assigned": True}
        store.clear_knowledge_items.assert_awaited_once_with(["a1"])
        set_result.assert_awaited_once_with("a1", False, None)
        task.delay.assert_called_once_with("a1", "u1")

    @pytest.mark.asyncio
    async def test_unassign_indexed_doc_clears_without_requeue(self):
        item = _existing_item()
        store = MagicMock()
        store.clear_knowledge_items = AsyncMock()
        set_result = AsyncMock()
        task = MagicMock()
        with (
            patch("routers.knowledge_bases.get_user_id", return_value="u1"),
            patch(
                "routers.knowledge_bases.assign_knowledge_item_to_kb",
                AsyncMock(return_value=True),
            ),
            patch(
                "repository.knowledge_items.get_knowledge_item_for_user",
                AsyncMock(return_value=item),
            ),
            patch("repository.knowledge_items.set_knowledge_item_index_result", set_result),
            patch("rag.rag_store.PgVectorStore", return_value=store),
            patch("tasks.registry.index_knowledge_item", task),
        ):
            result = await assign_knowledge_item_kb(
                "a1", AssignKBIn(knowledge_base_id=None), SimpleNamespace()
            )

        assert result == {"assigned": True}
        store.clear_knowledge_items.assert_awaited_once_with(["a1"])
        set_result.assert_awaited_once_with("a1", False, None)
        task.delay.assert_not_called()

    @pytest.mark.asyncio
    async def test_unindexed_item_assign_has_no_vector_side_effects(self):
        item = _existing_item(indexed=False, knowledge_base_id=None)
        store = MagicMock()
        store.clear_knowledge_items = AsyncMock()
        set_result = AsyncMock()
        task = MagicMock()
        with (
            patch("routers.knowledge_bases.get_user_id", return_value="u1"),
            patch(
                "routers.knowledge_bases.assign_knowledge_item_to_kb",
                AsyncMock(return_value=True),
            ),
            patch(
                "repository.knowledge_items.get_knowledge_item_for_user",
                AsyncMock(return_value=item),
            ),
            patch("repository.knowledge_items.set_knowledge_item_index_result", set_result),
            patch("rag.rag_store.PgVectorStore", return_value=store),
            patch("tasks.registry.index_knowledge_item", task),
        ):
            await assign_knowledge_item_kb(
                "a1", AssignKBIn(knowledge_base_id="kb-2"), SimpleNamespace()
            )

        store.clear_knowledge_items.assert_not_awaited()
        set_result.assert_not_awaited()
        task.delay.assert_not_called()

    @pytest.mark.asyncio
    async def test_batch_invalidates_only_changed_indexed_items(self):
        items = {
            "a1": _existing_item(id="a1"),
            "a2": _existing_item(id="a2", indexed=False),
        }
        store = MagicMock()
        store.clear_knowledge_items = AsyncMock()
        set_result = AsyncMock()
        task = MagicMock()
        with (
            patch("routers.knowledge_bases.get_user_id", return_value="u1"),
            patch(
                "routers.knowledge_bases.assign_knowledge_items_to_kb_batch",
                AsyncMock(
                    return_value={
                        "assigned": ["a1", "a2"],
                        "skipped": [],
                        # 仅 a1 的归属发生变化。
                        "previous_kb_ids": {"a1": "kb-1"},
                    }
                ),
            ),
            patch(
                "repository.knowledge_items.get_knowledge_item_for_user",
                AsyncMock(side_effect=lambda kid, uid: items.get(kid)),
            ),
            patch("repository.knowledge_items.set_knowledge_item_index_result", set_result),
            patch("rag.rag_store.PgVectorStore", return_value=store),
            patch("tasks.registry.index_knowledge_item", task),
            patch("routers.knowledge_bases.log_audit", AsyncMock()),
        ):
            result = await assign_knowledge_items_kb_batch(
                AssignKBBatchIn(knowledge_item_ids=["a1", "a2"], knowledge_base_id="kb-2"),
                SimpleNamespace(),
            )

        assert result["assignedCount"] == 2
        store.clear_knowledge_items.assert_awaited_once_with(["a1"])
        set_result.assert_awaited_once_with("a1", False, None)
        task.delay.assert_called_once_with("a1", "u1")
