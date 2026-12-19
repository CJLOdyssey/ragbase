"""知识条目 chunk 预览 API 测试（单元，内存 sqlite）。

使用共享的 routers/conftest.py fixtures。
"""

from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest

pytestmark = pytest.mark.unit


def _fake_knowledge_item(
    indexed: bool = True, knowledge_item_type: str = "document"
) -> SimpleNamespace:
    return SimpleNamespace(
        id="knowledge_item-1",
        name="产品手册.pdf",
        knowledge_item_type=knowledge_item_type,
        indexed=indexed,
    )


class TestKnowledgeItemChunks:
    async def test_missing_knowledge_item_returns_404(self, client):
        with patch("routers.knowledge_items.get_knowledge_item_for_user", return_value=None):
            response = client.get("/api/knowledge-items/knowledge_item-1/chunks")
        assert response.status_code == 404

    async def test_unindexed_knowledge_item_lists_manual_chunks(self, client):
        """无论自动索引状态如何，手动/QA chunk 都存在。"""
        with (
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                return_value=_fake_knowledge_item(indexed=False),
            ),
            patch(
                "rag.rag_store.PgVectorStore.list_knowledge_item_chunks",
                new_callable=AsyncMock,
                return_value=[
                    {
                        "id": "c1",
                        "enabled": True,
                        "text": "Q: 支持哪些部署?\nA: 云端与私有化",
                        "tags": [],
                        "metadata": {"qa": True},
                    }
                ],
            ),
        ):
            response = client.get("/api/knowledge-items/knowledge_item-1/chunks")
        assert response.status_code == 200
        body = response.json()
        assert len(body) == 1
        assert body[0]["text"] == "Q: 支持哪些部署?\nA: 云端与私有化"
        assert body[0]["metadata"]["qa"] is True

    async def test_returns_chunks_owner_scoped(self, client):
        mock_chunks = [
            {"text": "支持三种部署模式", "tags": ["spec"], "metadata": {"knowledge_item_name": "产品手册.pdf"}},
            {"text": "私有化部署需 4 核 8G", "tags": [], "metadata": {}},
        ]
        with (
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                return_value=_fake_knowledge_item(),
            ),
            patch(
                "rag.rag_store.PgVectorStore.list_knowledge_item_chunks",
                return_value=mock_chunks,
            ) as mock_list,
        ):
            response = client.get("/api/knowledge-items/knowledge_item-1/chunks")
        assert response.status_code == 200
        data = response.json()
        assert len(data) == 2
        assert data[0]["text"] == "支持三种部署模式"
        assert data[0]["tags"] == ["spec"]
        assert data[1]["text"] == "私有化部署需 4 核 8G"
        assert mock_list.await_args_list[0].args == ("knowledge_item-1", "admin-login")
        assert mock_list.await_args_list[0].kwargs == {"limit": 200, "offset": 0}

    async def test_chunks_pagination_params_forwarded(self, client):
        with (
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                return_value=_fake_knowledge_item(),
            ),
            patch(
                "rag.rag_store.PgVectorStore.list_knowledge_item_chunks",
                new_callable=AsyncMock,
                return_value=[],
            ) as mock_list,
        ):
            response = client.get(
                "/api/knowledge-items/knowledge_item-1/chunks?limit=500&offset=1000"
            )
        assert response.status_code == 200
        assert mock_list.await_args_list[0].kwargs == {"limit": 500, "offset": 1000}


class TestNonDocumentChunkGuards:
    async def test_image_item_rejects_manual_chunk(self, client):
        with patch(
            "routers.knowledge_items.get_knowledge_item_for_user",
            return_value=_fake_knowledge_item(knowledge_item_type="image"),
        ):
            response = client.post(
                "/api/knowledge-items/knowledge_item-1/chunks",
                json={"text": "hello"},
            )
        assert response.status_code == 400

    async def test_image_item_rejects_qa_chunks(self, client):
        with patch(
            "routers.knowledge_items.get_knowledge_item_for_user",
            return_value=_fake_knowledge_item(knowledge_item_type="image"),
        ):
            response = client.post(
                "/api/knowledge-items/knowledge_item-1/chunks/batch-qa",
                json={"pairs": [{"question": "q", "answer": "a"}]},
            )
        assert response.status_code == 400


class TestQaBatchImport:
    async def test_batch_qa_imports_and_embeds(self, client):
        """有效配对只做一次 embedding 并存储 N 个手动 chunk。"""
        with (
            patch("routers.knowledge_items.get_knowledge_item_for_user", return_value=_fake_knowledge_item()),
            patch(
                "routers.knowledge_items._embed_for_knowledge_item",
                new_callable=AsyncMock,
                return_value=([[0.1] * 1024, [0.2] * 1024], "bge-m3"),
            ),
            patch(
                "rag.rag_store.PgVectorStore.add_manual_chunk",
                new_callable=AsyncMock,
                side_effect=["cid-1", "cid-2"],
            ),
            patch(
                "rag.rag_store.PgVectorStore.count_knowledge_item_chunks",
                new_callable=AsyncMock,
                return_value=2,
            ),
            patch(
                "repository.knowledge_items.set_knowledge_item_index_result",
                new_callable=AsyncMock,
            ) as mock_set_result,
        ):
            response = client.post(
                "/api/knowledge-items/knowledge_item-1/chunks/batch-qa",
                json={
                    "pairs": [
                        {"question": "支持哪些部署方式？", "answer": "云端与私有化"},
                        {"question": "最低配置？", "answer": "4 核 8G"},
                    ]
                },
            )
        assert response.status_code == 201
        assert response.json() == {"created": 2}
        mock_set_result.assert_awaited_once_with("knowledge_item-1", True, None)

    async def test_batch_qa_rejects_empty_pair(self, client):
        response = client.post(
            "/api/knowledge-items/knowledge_item-1/chunks/batch-qa",
            json={"pairs": [{"question": "", "answer": "x"}]},
        )
        assert response.status_code == 422

    async def test_batch_qa_requires_owner(self, client):
        with patch("routers.knowledge_items.get_knowledge_item_for_user", return_value=None):
            response = client.post(
                "/api/knowledge-items/knowledge_item-1/chunks/batch-qa",
                json={"pairs": [{"question": "q", "answer": "a"}]},
            )
        assert response.status_code == 404


class TestKnowledgeItemTags:
    async def test_tags_roundtrip(self, client):
        """净化后的标签替换知识条目的标签集合（按所有者隔离）。"""
        from unittest.mock import AsyncMock

        knowledge_item = SimpleNamespace(
            id="knowledge_item-9",
            user_id="admin-login",
            name="手册.pdf",
            knowledge_item_type="document",
            indexed=True,
            tags=[],
            knowledge_base_id=None,
            source="upload",
            source_ref=None,
            updated_at=None,
            usage_count=0,
            size_bytes=1,
            storage_path="/tmp/x",
        )
        with (
            patch("routers.knowledge_items.get_knowledge_item_for_user", return_value=knowledge_item),
            patch(
                "repository.knowledge_items.update_knowledge_item_tags",
                new_callable=AsyncMock,
                side_effect=lambda aid, uid, tags: SimpleNamespace(
                    **{**knowledge_item.__dict__, "tags": tags}
                ),
            ),
            patch("routers.knowledge_items._chunk_counts_for", new_callable=AsyncMock, return_value={}),
            patch("rag.rag_store.PgVectorStore") as store_cls,
        ):
            store = store_cls.return_value
            store.sync_chunks_tags = AsyncMock()
            response = client.put(
                "/api/knowledge-items/knowledge_item-9/tags",
                json={"tags": ["API", "部署 ", "api"]},
            )
        assert response.status_code == 200
        body = response.json()
        assert body["tags"] == ["api", "部署"]
        store.sync_chunks_tags.assert_awaited_once_with(
            "knowledge_item-9", "admin-login", [], ["api", "部署"]
        )


class TestChunkInputValidation:
    def test_chunk_text_rejects_whitespace_only(self):
        from pydantic import ValidationError
        from routers.knowledge_items import ChunkTextIn

        with pytest.raises(ValidationError):
            ChunkTextIn(text="   \n\t ")

    def test_chunk_qa_rejects_whitespace_only(self):
        from pydantic import ValidationError
        from routers.knowledge_items import ChunkQAPairIn

        with pytest.raises(ValidationError):
            ChunkQAPairIn(question="  ", answer="答案")
        with pytest.raises(ValidationError):
            ChunkQAPairIn(question="问题", answer="   ")


class TestRenameKnowledgeItem:
    async def test_rename_keeps_multiple_dots_and_syncs_chunks(self, client):
        existing = SimpleNamespace(
            id="knowledge_item-1",
            user_id="admin-login",
            name="v1.2.report.pdf",
            knowledge_item_type="document",
            indexed=True,
            tags=[],
            knowledge_base_id=None,
            source="upload",
            source_ref=None,
            updated_at=None,
            usage_count=0,
            size_bytes=1,
            storage_path="/tmp/x",
        )
        renamed = SimpleNamespace(**{**existing.__dict__, "name": "v1.3.final.pdf"})
        with (
            patch("routers.knowledge_items.get_knowledge_item_for_user", return_value=existing),
            patch(
                "routers.knowledge_items.update_knowledge_item_name",
                new_callable=AsyncMock,
                return_value=renamed,
            ),
            patch("routers.knowledge_items._chunk_counts_for", new_callable=AsyncMock, return_value={}),
            patch("rag.rag_store.PgVectorStore") as store_cls,
        ):
            store_cls.return_value.sync_knowledge_item_name = AsyncMock()
            response = client.put(
                "/api/knowledge-items/knowledge_item-1",
                params={"name": "v1.3.final"},
            )
        assert response.status_code == 200
        assert response.json()["name"] == "v1.3.final.pdf"
        store_cls.return_value.sync_knowledge_item_name.assert_awaited_once_with(
            "knowledge_item-1", "admin-login", "v1.3.final.pdf"
        )


class TestManualChunkIndexStateSync:
    async def test_delete_last_chunk_marks_item_pending(self, client):
        """删除最后一个分块后条目回退为待索引，列表不再显示已索引。"""
        with (
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                return_value=_fake_knowledge_item(indexed=True),
            ),
            patch(
                "rag.rag_store.PgVectorStore.delete_chunk",
                new_callable=AsyncMock,
                return_value=True,
            ),
            patch(
                "rag.rag_store.PgVectorStore.count_knowledge_item_chunks",
                new_callable=AsyncMock,
                return_value=0,
            ),
            patch(
                "repository.knowledge_items.set_knowledge_item_index_result",
                new_callable=AsyncMock,
            ) as mock_set_result,
        ):
            response = client.delete(
                "/api/knowledge-items/knowledge_item-1/chunks/chunk-1"
            )
        assert response.status_code == 200
        mock_set_result.assert_awaited_once_with("knowledge_item-1", False, None)
