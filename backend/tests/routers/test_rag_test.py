"""RAG 测试检索 API 测试（单元测试，内存 SQLite）。

使用共享的 routers/conftest.py 夹具。
"""

from unittest.mock import AsyncMock, patch

import pytest

pytestmark = pytest.mark.unit


class TestRagTestRetrieval:
    async def test_empty_query_rejected(self, client):
        response = client.post("/api/rag/test-retrieval", json={"query": "  "})
        assert response.status_code == 400

    async def test_no_embedding_returns_empty(self, client):
        """没有嵌入 provider 时，pipeline 不产生任何命中。"""
        with patch(
            "routers.rag_test.retrieve_sources",
            return_value=[],
        ):
            response = client.post(
                "/api/rag/test-retrieval",
                json={"query": "产品支持哪些部署方式？"},
            )
        assert response.status_code == 200
        data = response.json()
        assert data["originalQuery"] == "产品支持哪些部署方式？"
        assert data["query"] == "产品支持哪些部署方式？"
        assert data["hitCount"] == 0
        assert data["embeddingConfigured"] is False
        assert data["sources"] == []

    async def test_returns_structured_sources(self, client):
        mock_sources = [
            {
                "knowledge_item_id": "knowledge_item-1",
                "knowledge_item_name": "产品手册.pdf",
                "text": "支持私有化部署",
                "similarity": 0.72,
            },
        ]
        with patch(
            "routers.rag_test.retrieve_sources",
            return_value=mock_sources,
        ):
            response = client.post(
                "/api/rag/test-retrieval",
                json={"query": "支持哪些部署方式？", "top_k": 3},
            )
        assert response.status_code == 200
        data = response.json()
        assert data["hitCount"] == 1
        assert data["sources"][0]["knowledgeItemId"] == "knowledge_item-1"
        assert data["sources"][0]["knowledgeItemName"] == "产品手册.pdf"
        assert data["sources"][0]["similarity"] == 0.72

    async def test_kb_scope_passes_knowledge_item_ids(self, client):
        """knowledgeBaseId 解析为 knowledge_item id 列表并转发给 retrieve_sources。"""
        with (
            patch(
                "routers.rag_test.list_knowledge_item_ids_by_kb",
                return_value=["knowledge_item-1", "knowledge_item-2"],
            ) as mock_kb,
            patch(
                "routers.rag_test.retrieve_sources",
                return_value=[],
            ) as mock_rs,
        ):
            response = client.post(
                "/api/rag/test-retrieval",
                json={"query": "部署方式", "knowledgeBaseId": "kb-1"},
            )
        assert response.status_code == 200
        mock_kb.assert_awaited_once_with("kb-1", "admin-login")
        mock_rs.assert_awaited_once()
        kwargs = mock_rs.await_args_list[0].kwargs
        assert kwargs is not None
        assert kwargs["knowledge_item_ids"] == ["knowledge_item-1", "knowledge_item-2"]
        assert kwargs["user_id"] == "admin-login"

    async def test_rewrite_applies(self, client):
        """rewrite=true 时先改写再检索。"""
        with (
            patch(
                "routers.rag_test.rewrite_query",
                return_value="私有化部署需要什么硬件？",
            ),
            patch(
                "routers.rag_test.retrieve_sources",
                return_value=[],
            ) as mock_rs,
        ):
            response = client.post(
                "/api/rag/test-retrieval",
                json={"query": "需要什么硬件？", "rewrite": True},
            )
        assert response.status_code == 200
        data = response.json()
        assert data["originalQuery"] == "需要什么硬件？"
        assert data["query"] == "私有化部署需要什么硬件？"
        kwargs = mock_rs.await_args_list[0].kwargs
        assert kwargs is not None
        assert kwargs["query"] == "私有化部署需要什么硬件？"


    async def test_similarity_threshold_forwarded_to_retrieval(self, client):
        """similarity 与 FastGPT 字段对齐并传给检索层作为 min_score。"""
        with patch(
            "routers.rag_test.retrieve_sources",
            new=AsyncMock(return_value=[]),
        ) as mock_rs:
            response = client.post(
                "/api/rag/test-retrieval",
                json={"query": "部署方式", "similarity": 0.15},
            )
        assert response.status_code == 200
        assert response.json()["similarity"] == 0.15
        kwargs = mock_rs.await_args.kwargs
        assert kwargs["min_score"] == 0.15

    async def test_similarity_accepts_min_score_alias(self, client):
        with patch(
            "routers.rag_test.retrieve_sources",
            new=AsyncMock(return_value=[]),
        ) as mock_rs:
            response = client.post(
                "/api/rag/test-retrieval",
                json={"query": "部署方式", "minScore": 0.2},
            )
        assert response.status_code == 200
        assert mock_rs.await_args.kwargs["min_score"] == 0.2
