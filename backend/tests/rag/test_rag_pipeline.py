"""RAG 流水线测试（backend/rag/rag_pipeline.py）。"""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from rag import rag_pipeline
from rag.rag_chunking import Chunk


@pytest.fixture(autouse=True)
def _stub_embed_model_groups(monkeypatch):
    """让检索测试不依赖数据库：默认作用域只包含一个历史 cohort。

    使用 MagicMock store 的测试会自行设置 ``embed_model_groups``，
    因此会遮蔽这个类级别桩。
    """
    monkeypatch.setattr(
        rag_pipeline.PgVectorStore,
        "embed_model_groups",
        AsyncMock(return_value=[None]),
        raising=True,
    )


class TestRagPipeline:
    def test_get_vector_store(self):
        """进程级只保留无用户状态的向量库。"""
        assert rag_pipeline.get_vector_store() is rag_pipeline._vector_store
        assert not hasattr(rag_pipeline, "_embedding_provider")

    def test_resolve_provider_without_config_returns_none(self):
        """解析不到该用户密钥时返回 None，不借用他人配置。"""
        import asyncio

        async def _no_config(user_id: str, preferred_model: str | None = None):
            return None

        with patch("repository.keys.get_embedding_config", _no_config):
            assert asyncio.run(rag_pipeline.resolve_embedding_provider("u1")) is None

    @pytest.mark.asyncio
    async def test_ingest_empty_messages(self):
        with patch.object(rag_pipeline._vector_store, "add", new_callable=AsyncMock):
            await rag_pipeline.ingest_session_messages("s1", "r1", [])
            rag_pipeline._vector_store.add.assert_not_called()

    @pytest.mark.asyncio
    async def test_ingest_no_embedding_provider(self):
        with (
            patch.object(
                rag_pipeline,
                "resolve_embedding_provider",
                new=AsyncMock(return_value=None),
            ),
            patch.object(
                rag_pipeline._vector_store, "add", new_callable=AsyncMock
            ) as mock_add,
        ):
            await rag_pipeline.ingest_session_messages(
                "s1", "r1", [{"content": "hello"}]
            )
        mock_add.assert_not_called()

    @pytest.mark.asyncio
    async def test_retrieve_no_embedding_provider(self):
        with patch.object(
            rag_pipeline,
            "resolve_embedding_provider",
            new=AsyncMock(return_value=None),
        ):
            result = await rag_pipeline.retrieve_context("query", user_id="u1")
        assert result == ""

    @pytest.mark.asyncio
    async def test_retrieve_empty_results(self):
        provider = MagicMock()
        provider.embed_query = AsyncMock(return_value=[0.1] * 1024)
        with patch.object(
            rag_pipeline._vector_store,
            "search",
            new_callable=AsyncMock,
            return_value=[],
        ):
            result = await rag_pipeline.retrieve_context(
                "query", user_id="u1", provider=provider
            )
        assert result == ""

    @pytest.mark.asyncio
    async def test_search_results_reranks_when_over_top_k(self):
        """_search_results：rerank=True 且结果数多于 top_k → 执行 rerank。"""
        provider = MagicMock()
        provider.embed_query = AsyncMock(return_value=[0.1] * 1024)
        store = MagicMock()
        store.embed_model_groups = AsyncMock(return_value=[None])
        store.search = AsyncMock(
            return_value=[
                {
                    "knowledge_item_id": f"a-{i}",
                    "metadata": {},
                    "score": 1 / (60 + i + 1),
                    "similarity": 0.9,
                }
                for i in range(3)
            ]
        )
        with (
            patch.object(rag_pipeline, "_vector_store", store),
            patch.object(
                rag_pipeline, "_rerank_results", new_callable=AsyncMock
            ) as m_rerank,
        ):
            out = await rag_pipeline._search_results(
                "query", user_id="u1", top_k=2, rerank=True, provider=provider
            )
        m_rerank.assert_awaited_once_with(
            "query", store.search.return_value, 2, "u1"
        )
        assert out is m_rerank.return_value

    @pytest.mark.asyncio
    async def test_search_results_skips_rerank_within_top_k(self):
        """rerank=True 但结果数 ≤ top_k → 不调用 rerank。"""
        provider = MagicMock()
        provider.embed_query = AsyncMock(return_value=[0.1] * 1024)
        store = MagicMock()
        store.embed_model_groups = AsyncMock(return_value=[None])
        store.search = AsyncMock(return_value=[{"knowledge_item_id": "a-1"}])
        with (
            patch.object(rag_pipeline, "_vector_store", store),
            patch.object(
                rag_pipeline, "_rerank_results", new_callable=AsyncMock
            ) as m_rerank,
        ):
            await rag_pipeline._search_results(
                "query", user_id="u1", top_k=5, rerank=True, provider=provider
            )
        m_rerank.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_ingest_messages_success(self):
        provider = MagicMock()
        provider.embed = AsyncMock(return_value=[[0.1] * 1024, [0.2] * 1024])
        with patch.object(
            rag_pipeline._vector_store, "add", new_callable=AsyncMock
        ) as mock_add:
            messages = [
                {"content": "Hello world"},
                {"content": "This is a test message"},
            ]
            await rag_pipeline.ingest_session_messages(
                "s1", "r1", messages, user_id="u1", provider=provider
            )
            mock_add.assert_called_once()
            assert mock_add.call_args.kwargs["user_id"] == "u1"
            chunks = mock_add.call_args[0][0]
            assert len(chunks) > 0
            assert all(isinstance(c, Chunk) for c in chunks)
            assert all(c.session_id == "s1" for c in chunks)
            assert all(c.run_id == "r1" for c in chunks)

    @pytest.mark.asyncio
    async def test_ingest_messages_with_empty_content(self):
        provider = MagicMock()
        provider.embed = AsyncMock(return_value=[[0.1] * 1024])
        with patch.object(
            rag_pipeline._vector_store, "add", new_callable=AsyncMock
        ) as mock_add:
            messages = [
                {"content": ""},
                {"content": None},
                {"content": "Valid content here"},
            ]
            await rag_pipeline.ingest_session_messages(
                "s1", "r1", messages, provider=provider
            )
            mock_add.assert_called_once()

    @pytest.mark.asyncio
    async def test_ingest_messages_without_content_key(self):
        provider = MagicMock()
        provider.embed = AsyncMock(return_value=[[0.1] * 1024])
        with patch.object(
            rag_pipeline._vector_store, "add", new_callable=AsyncMock
        ) as mock_add:
            messages = [
                {"role": "user"},  # 没有 content 字段
                {"role": "assistant", "content": "Valid content"},
            ]
            await rag_pipeline.ingest_session_messages(
                "s1", "r1", messages, provider=provider
            )
            mock_add.assert_called_once()

    @pytest.mark.asyncio
    async def test_retrieve_with_results(self):
        provider = MagicMock()
        provider.embed_query = AsyncMock(return_value=[0.1] * 1024)
        search_results = [
            {
                "text": "Result one",
                "similarity": 0.95,
                "tags": ["python", "test"],
                "session_id": "s1",
                "run_id": "r1",
                "knowledge_item_id": None,
                "metadata": {},
            },
            {
                "text": "Result two",
                "similarity": 0.80,
                "tags": [],
                "session_id": "s1",
                "run_id": "r1",
                "knowledge_item_id": None,
                "metadata": {},
            },
        ]
        with patch.object(
            rag_pipeline._vector_store,
            "search",
            new_callable=AsyncMock,
            return_value=search_results,
        ):
            result = await rag_pipeline.retrieve_context(
                "test query",
                user_id="u1",
                session_id="s1",
                provider=provider,
            )
        assert "Result one" in result
        assert "Result two" in result
        assert "0.95" in result
        assert "0.80" in result
        assert "[python, test]" in result

    @pytest.mark.asyncio
    async def test_retrieve_includes_knowledge_item_trace(self):
        provider = MagicMock()
        provider.embed_query = AsyncMock(return_value=[0.1] * 1024)
        search_results = [
            {
                "text": "Result from knowledge_item",
                "similarity": 0.90,
                "tags": [],
                "session_id": "knowledge_item:a1",
                "run_id": None,
                "knowledge_item_id": "a1",
                "metadata": {"knowledge_item_name": "运维手册"},
            },
        ]
        with patch.object(
            rag_pipeline._vector_store,
            "search",
            new_callable=AsyncMock,
            return_value=search_results,
        ):
            result = await rag_pipeline.retrieve_context(
                "query", user_id="u1", provider=provider
            )
        assert "Result from knowledge_item" in result
        assert "[知识条目: 运维手册]" in result

    @pytest.mark.asyncio
    async def test_retrieve_with_tags_filter(self):
        provider = MagicMock()
        provider.embed_query = AsyncMock(return_value=[0.1] * 1024)
        with patch.object(
            rag_pipeline._vector_store,
            "search",
            new_callable=AsyncMock,
            return_value=[],
        ) as mock_search:
            await rag_pipeline.retrieve_context(
                "query", user_id="u1", tags=["python", "bug"], provider=provider
            )
            mock_search.assert_called_once()
            call_kwargs = mock_search.call_args[1]
            assert call_kwargs["user_id"] == "u1"
            assert call_kwargs["tag_filter"] == ["python", "bug"]

    @pytest.mark.asyncio
    async def test_retrieve_sources_structured(self):
        """retrieve_sources：结构化来源（knowledge_item_id/knowledge_item_name/text/similarity）供引文 UI。"""
        search_results = [
            {
                "knowledge_item_id": "a1",
                "metadata": {"knowledge_item_name": "手册"},
                "text": "chunk text",
                "similarity": 0.9,
                "tags": [],
            },
        ]
        with patch.object(
            rag_pipeline._vector_store,
            "search",
            new_callable=AsyncMock,
            return_value=search_results,
        ):
            sources = await rag_pipeline.retrieve_sources(
                "query", user_id="u1", retrieval_method="lexical"
            )

        assert sources == [
            {
                "knowledge_item_id": "a1",
                "knowledge_item_name": "手册",
                "text": "chunk text",
                "similarity": 0.9,
            }
        ]

    @pytest.mark.asyncio
    async def test_search_multi_cohort_merges_by_score(self):
        """多 embedding cohort：逐模型取配置/embed/检索，按 score 合并排序。"""
        store = MagicMock()
        store.embed_model_groups = AsyncMock(return_value=["model-a", "model-b"])
        store.search = AsyncMock(
            side_effect=[
                [{"knowledge_item_id": "a1", "metadata": {}, "score": 0.8, "similarity": 0.8}],
                [{"knowledge_item_id": "b1", "metadata": {}, "score": 0.6, "similarity": 0.6}],
            ]
        )
        cfg = {"api_key": "k", "model": "model-a", "base_url": "https://x"}
        provider_inst = MagicMock()
        provider_inst.embed_query = AsyncMock(return_value=[0.1] * 1024)
        provider_factory = MagicMock(return_value=provider_inst)
        with (
            patch.object(rag_pipeline, "_vector_store", store),
            patch(
                "repository.keys.get_embedding_config",
                new=AsyncMock(return_value=cfg),
            ) as m_cfg,
            patch.object(rag_pipeline, "EmbeddingProvider", provider_factory),
        ):
            out = await rag_pipeline._search_results("query", user_id="u1")

        assert [r["knowledge_item_id"] for r in out] == ["a1", "b1"]
        assert store.search.await_count == 2
        # 每个 cohort 独立检索（向量只在自身模型空间内比较）。
        search_kwargs = [c.kwargs for c in store.search.await_args_list]
        assert search_kwargs[0]["embed_model"] == "model-a"
        assert search_kwargs[1]["embed_model"] == "model-b"
        # 配置必须按请求用户解析，不能落到全库池。
        assert all(c.kwargs["user_id"] == "u1" for c in m_cfg.await_args_list)

    @pytest.mark.asyncio
    async def test_search_multi_cohort_skips_missing_config(self):
        """某 cohort 无 embedding 配置 → 跳过该组，其余正常合并。"""
        store = MagicMock()
        store.embed_model_groups = AsyncMock(return_value=["model-a", "model-b"])
        store.search = AsyncMock(
            return_value=[
                {"knowledge_item_id": "b1", "metadata": {}, "score": 0.6, "similarity": 0.6}
            ]
        )
        cfg = {"api_key": "k", "model": "model-a", "base_url": "https://x"}
        provider_inst = MagicMock()
        provider_inst.embed_query = AsyncMock(return_value=[0.1] * 1024)
        provider_factory = MagicMock(return_value=provider_inst)
        with (
            patch.object(rag_pipeline, "_vector_store", store),
            # model-a 无配置被跳过；model-b 有配置正常检索。
            patch(
                "repository.keys.get_embedding_config",
                new=AsyncMock(side_effect=[None, cfg]),
            ),
            patch.object(rag_pipeline, "EmbeddingProvider", provider_factory),
        ):
            out = await rag_pipeline._search_results("query", user_id="u1")

        assert [r["knowledge_item_id"] for r in out] == ["b1"]
        store.search.assert_awaited_once()

    @pytest.mark.asyncio
    async def test_search_multi_cohort_embedding_failure_skips_group(self):
        """某 cohort embed 失败 → 该组跳过，不中断整体检索。"""
        store = MagicMock()
        store.embed_model_groups = AsyncMock(return_value=["model-a", "model-b"])
        store.search = AsyncMock(
            return_value=[
                {"knowledge_item_id": "b1", "metadata": {}, "score": 0.6, "similarity": 0.6}
            ]
        )
        cfg = {"api_key": "k", "model": "model-a", "base_url": "https://x"}
        provider_inst = MagicMock()
        provider_inst.embed_query = AsyncMock(
            side_effect=[RuntimeError("embed down"), [0.1] * 1024]
        )
        provider_factory = MagicMock(return_value=provider_inst)
        with (
            patch.object(rag_pipeline, "_vector_store", store),
            patch(
                "repository.keys.get_embedding_config",
                new=AsyncMock(return_value=cfg),
            ),
            patch.object(rag_pipeline, "EmbeddingProvider", provider_factory),
        ):
            out = await rag_pipeline._search_results("query", user_id="u1")

        assert [r["knowledge_item_id"] for r in out] == ["b1"]
        store.search.assert_awaited_once()

    @pytest.mark.asyncio
    async def test_retrieve_with_top_k(self):
        provider = MagicMock()
        provider.embed_query = AsyncMock(return_value=[0.1] * 1024)
        with patch.object(
            rag_pipeline._vector_store,
            "search",
            new_callable=AsyncMock,
            return_value=[],
        ) as mock_search:
            await rag_pipeline.retrieve_context(
                "query", user_id="u1", top_k=10, provider=provider
            )
            call_kwargs = mock_search.call_args[1]
            assert call_kwargs["top_k"] == 10

    @pytest.mark.asyncio
    async def test_retrieve_default_min_score_applied(self):
        provider = MagicMock()
        provider.embed_query = AsyncMock(return_value=[0.1] * 1024)
        with patch.object(
            rag_pipeline._vector_store,
            "search",
            new_callable=AsyncMock,
            return_value=[],
        ) as mock_search:
            await rag_pipeline.retrieve_context(
                "query", user_id="u1", provider=provider
            )
            call_kwargs = mock_search.call_args[1]
            assert call_kwargs["min_score"] == rag_pipeline.DEFAULT_MIN_SCORE

    @pytest.mark.asyncio
    async def test_retrieve_explicit_min_score_override(self):
        provider = MagicMock()
        provider.embed_query = AsyncMock(return_value=[0.1] * 1024)
        with patch.object(
            rag_pipeline._vector_store,
            "search",
            new_callable=AsyncMock,
            return_value=[],
        ) as mock_search:
            await rag_pipeline.retrieve_context(
                "query", user_id="u1", min_score=0.7, provider=provider
            )
            call_kwargs = mock_search.call_args[1]
            assert call_kwargs["min_score"] == 0.7

    @pytest.mark.asyncio
    async def test_retrieve_min_score_disabled(self):
        provider = MagicMock()
        provider.embed_query = AsyncMock(return_value=[0.1] * 1024)
        with patch.object(
            rag_pipeline._vector_store,
            "search",
            new_callable=AsyncMock,
            return_value=[],
        ) as mock_search:
            await rag_pipeline.retrieve_context(
                "query", user_id="u1", min_score=None, provider=provider
            )
            call_kwargs = mock_search.call_args[1]
            assert call_kwargs["min_score"] is None

    @pytest.mark.asyncio
    async def test_ingest_messages_chunk_embeddings_assigned(self):
        provider = MagicMock()
        provider.embed = AsyncMock(return_value=[[0.1] * 1024])
        with patch.object(
            rag_pipeline._vector_store, "add", new_callable=AsyncMock
        ) as mock_add:
            await rag_pipeline.ingest_session_messages(
                "s1", "r1", [{"content": "test"}], provider=provider
            )
            chunks = mock_add.call_args[0][0]
            for chunk in chunks:
                assert chunk.embedding is not None
                assert len(chunk.embedding) == 1024

    @pytest.mark.asyncio
    async def test_retrieve_single_result_no_tags(self):
        provider = MagicMock()
        provider.embed_query = AsyncMock(return_value=[0.1] * 1024)
        search_results = [
            {
                "text": "Single result",
                "similarity": 0.90,
                "tags": [],
                "session_id": "s1",
                "run_id": "r1",
                "knowledge_item_id": None,
                "metadata": {},
            },
        ]
        with patch.object(
            rag_pipeline._vector_store,
            "search",
            new_callable=AsyncMock,
            return_value=search_results,
        ):
            result = await rag_pipeline.retrieve_context(
                "query", user_id="u1", provider=provider
            )
        assert "Single result" in result
        assert "0.90" in result
        # 空 tags：不渲染 tag 段（相似度标签本身含方括号，故不能断言不含 "["）。
        assert "[python, test]" not in result

    @pytest.mark.asyncio
    async def test_ingest_whole_text_too_short_for_chunks(self):
        provider = MagicMock()
        provider.embed = AsyncMock(return_value=[[0.1] * 1024])
        with patch.object(
            rag_pipeline._vector_store, "add", new_callable=AsyncMock
        ) as mock_add:
            # 仅含空白的消息会被过滤，结果为空
            messages = [{"content": ""}]
            await rag_pipeline.ingest_session_messages(
                "s1", "r1", messages, provider=provider
            )
            mock_add.assert_not_called()

    @pytest.mark.asyncio
    async def test_ingest_whitespace_only_content_returns_early(self):
        provider = MagicMock()
        provider.embed = AsyncMock(return_value=[[0.1] * 1024])
        with patch.object(
            rag_pipeline._vector_store, "add", new_callable=AsyncMock
        ) as mock_add:
            messages = [{"content": "   "}, {"content": "\n\t"}]
            await rag_pipeline.ingest_session_messages(
                "s1", "r1", messages, provider=provider
            )
            mock_add.assert_not_called()
            provider.embed.assert_not_called()

    @pytest.mark.asyncio
    async def test_advanced_retrieval_resolves_llm_key_not_embedding_key(self):
        """拆解/HyDE 的密钥来自 llm 能力解析，不能借用 embedding 密钥。"""
        with (
            patch(
                "repository.keys.get_llm_config",
                new=AsyncMock(return_value=None),
            ) as llm_cfg,
            patch(
                "repository.keys.get_embedding_config",
                new=AsyncMock(return_value=None),
            ) as embed_cfg,
            patch(
                "rag.rag_pipeline.retrieve_context",
                new=AsyncMock(return_value="fallback-context"),
            ) as standard,
        ):
            out = await rag_pipeline.retrieve_context_advanced("query", user_id="u1")

        llm_cfg.assert_awaited_once_with(user_id="u1")
        embed_cfg.assert_not_awaited()
        standard.assert_awaited_once()
        assert out == "fallback-context"
