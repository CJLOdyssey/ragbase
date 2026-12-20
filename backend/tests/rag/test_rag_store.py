"""RAG 向量库测试（backend/rag/rag_store.py）。"""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest
import rag.rag_store as rag_store
from rag.rag_chunking import Chunk
from rag.rag_store import PgVectorStore, _rrf_fuse


@pytest.fixture(autouse=True)
def _schema_presumed_ready(monkeypatch):
    """业务用例默认视为「表已就绪」，只统计各自的业务语句。"""
    monkeypatch.setattr(rag_store, "_schema_ready", True)


class _AsyncSessionCtx:
    """产出 mock session 的异步上下文管理器。"""

    def __init__(self, session: AsyncMock):
        self._session = session

    async def __aenter__(self):
        return self._session

    async def __aexit__(self, *args):
        pass


class _SessionFactory:
    """Mock 工厂：factory() 返回一个产出 session 的异步上下文管理器。"""

    def __init__(self, session: AsyncMock):
        self._session = session

    def __call__(self):
        return _AsyncSessionCtx(self._session)


def _patch_db(session: AsyncMock):
    """打补丁 get_session_factory，使其返回产出给定 session 的工厂。"""
    factory = _SessionFactory(session)
    return patch("core.infra.database.get_session_factory", return_value=factory)


def _result(scalar: object = None) -> MagicMock:
    """构造可 await 的 execute 返回值，scalar() 给出查表结果。"""
    result = MagicMock()
    result.scalar.return_value = scalar
    return result


def _session(regclass: object = None, effects: list[object] | None = None) -> AsyncMock:
    """构造 mock 会话：首次 execute 返回 regclass 查询结果，其余按 effects 走。"""
    session = AsyncMock()
    values: list[object] = [_result(regclass)]
    values += list(effects or [])
    if len(values) == 1:
        session.execute = AsyncMock(return_value=values[0])
    else:
        session.execute = AsyncMock(side_effect=values)
    return session


def _row(row_id: str, text: str, similarity: float, **extra: object) -> tuple[object, ...]:
    """构造一条搜索结果行：(id, text, tags, session_id, run_id, knowledge_item_id, metadata, similarity)。"""
    return (
        row_id,
        text,
        extra.get("tags", ["tag1"]),
        extra.get("session_id", "s1"),
        extra.get("run_id", "r1"),
        extra.get("knowledge_item_id"),
        extra.get("metadata", {}),
        similarity,
    )


class TestPgVectorStore:
    def test_init(self):
        store = PgVectorStore()
        assert callable(store._ensure_table)

    # ── 表结构初始化测试 ──────────────────────────────────────────────

    @pytest.mark.asyncio
    async def test_schema_bootstrap_runs_once_per_process(self, monkeypatch):
        """进程内只初始化一次，第二次调用不再碰数据库。"""
        monkeypatch.setattr(rag_store, "_schema_ready", False)
        # 建表/建索引用例固定在小维度（可建索引），超限退化另有专门用例。
        monkeypatch.setattr(rag_store, "EMBEDDING_DIM", 1024)
        mock_session = _session(regclass=None)
        with _patch_db(mock_session):
            await PgVectorStore()._ensure_table()
            first = mock_session.execute.call_count
            assert first == 4  # 查表 + 建扩展 + 建表 + 建索引
            await PgVectorStore()._ensure_table()
            assert mock_session.execute.call_count == first

    @pytest.mark.asyncio
    async def test_schema_bootstrap_skipped_when_table_exists(self, monkeypatch):
        """表已存在时一条 DDL 都不发。"""
        monkeypatch.setattr(rag_store, "_schema_ready", False)
        # 建表/建索引用例固定在小维度（可建索引），超限退化另有专门用例。
        monkeypatch.setattr(rag_store, "EMBEDDING_DIM", 1024)
        mock_session = _session(regclass="vector_chunks")
        with _patch_db(mock_session):
            await PgVectorStore()._ensure_table()
            assert mock_session.execute.call_count == 1
            sql = str(mock_session.execute.call_args_list[0][0][0])
            assert "to_regclass" in sql

    @pytest.mark.asyncio
    async def test_schema_bootstrap_creates_extension_table_index(self, monkeypatch):
        monkeypatch.setattr(rag_store, "_schema_ready", False)
        # 建表/建索引用例固定在小维度（可建索引），超限退化另有专门用例。
        monkeypatch.setattr(rag_store, "EMBEDDING_DIM", 1024)
        mock_session = _session(regclass=None)
        with _patch_db(mock_session):
            await PgVectorStore()._ensure_table()
            sqls = [str(c[0][0]) for c in mock_session.execute.call_args_list]
            assert "CREATE EXTENSION" in sqls[1]
            assert "CREATE TABLE" in sqls[2]
            assert "CREATE INDEX" in sqls[3]

    @pytest.mark.asyncio
    async def test_schema_bootstrap_extension_failure_still_continues(self, monkeypatch):
        monkeypatch.setattr(rag_store, "_schema_ready", False)
        # 建表/建索引用例固定在小维度（可建索引），超限退化另有专门用例。
        monkeypatch.setattr(rag_store, "EMBEDDING_DIM", 1024)
        mock_session = _session(
            regclass=None,
            effects=[Exception("no superuser"), None, None],
        )
        with _patch_db(mock_session):
            await PgVectorStore()._ensure_table()
            assert rag_store._schema_ready is True

    @pytest.mark.asyncio
    async def test_schema_bootstrap_index_fallback_to_ivfflat(self, monkeypatch):
        monkeypatch.setattr(rag_store, "_schema_ready", False)
        # 建表/建索引用例固定在小维度（可建索引），超限退化另有专门用例。
        monkeypatch.setattr(rag_store, "EMBEDDING_DIM", 1024)
        mock_session = _session(
            regclass=None,
            effects=[None, None, Exception("HNSW not supported"), None],
        )
        with _patch_db(mock_session):
            await PgVectorStore()._ensure_table()
            sqls = [str(c[0][0]) for c in mock_session.execute.call_args_list]
            assert rag_store._schema_ready is True
            assert "ivfflat" in sqls[4]

    @pytest.mark.asyncio
    async def test_schema_bootstrap_both_indexes_fail(self, monkeypatch):
        monkeypatch.setattr(rag_store, "_schema_ready", False)
        # 建表/建索引用例固定在小维度（可建索引），超限退化另有专门用例。
        monkeypatch.setattr(rag_store, "EMBEDDING_DIM", 1024)
        mock_session = _session(
            regclass=None,
            effects=[None, None, Exception("HNSW not supported"), Exception("IVFFlat not supported")],
        )
        with _patch_db(mock_session):
            await PgVectorStore()._ensure_table()
            assert rag_store._schema_ready is True

    @pytest.mark.asyncio
    async def test_schema_bootstrap_skips_index_when_dim_exceeds_limit(self, monkeypatch):
        """维度超过 pgvector 索引上限（2000）时不建索引，检索退化为顺序扫描。"""
        monkeypatch.setattr(rag_store, "_schema_ready", False)
        monkeypatch.setattr(rag_store, "EMBEDDING_DIM", 4001)
        mock_session = _session(regclass=None)
        with _patch_db(mock_session):
            await PgVectorStore()._ensure_table()
        sqls = [str(c[0][0]) for c in mock_session.execute.call_args_list]
        assert "CREATE TABLE" in sqls[2]
        assert "halfvec(4001)" in sqls[2]
        assert not any("CREATE INDEX" in s for s in sqls)
        assert rag_store._schema_ready is True

    # ── add() 测试 ────────────────────────────────────────────────────

    @pytest.mark.asyncio
    async def test_add_empty_chunks(self):
        store = PgVectorStore()
        with patch("core.infra.database.get_session_factory") as factory:
            await store.add([], user_id="u1")
        factory.assert_not_called()

    @pytest.mark.asyncio
    async def test_add_chunks_with_embeddings(self):
        store = PgVectorStore()
        mock_session = AsyncMock()
        chunks = [
            Chunk(id="c1", text="hello", session_id="s1", run_id="r1", embedding=[0.1] * 1024, tags=["test"]),
            Chunk(id="c2", text="world", session_id="s1", run_id="r1", embedding=[0.2] * 1024, tags=[]),
        ]
        with _patch_db(mock_session):
            await store.add(chunks, user_id="u1")
            # 整批一次 executemany，两条分块在同一批参数里
            assert mock_session.execute.call_count == 1
            assert len(mock_session.execute.call_args_list[0][0][1]) == 2

    @pytest.mark.asyncio
    async def test_add_chunks_without_embeddings_skipped(self):
        store = PgVectorStore()
        mock_session = AsyncMock()
        chunks = [
            Chunk(id="c1", text="hello", session_id="s1", run_id="r1", embedding=None),
            Chunk(id="c2", text="world", session_id="s1", run_id="r1"),
        ]
        with _patch_db(mock_session):
            await store.add(chunks, user_id="u1")
            # 3 次 DDL + 0 次 INSERT（全部跳过）
            assert mock_session.execute.call_count == 0

    @pytest.mark.asyncio
    async def test_add_mixed_embeddings(self):
        store = PgVectorStore()
        mock_session = AsyncMock()
        chunks = [
            Chunk(id="c1", text="with emb", session_id="s1", run_id="r1", embedding=[0.1] * 1024),
            Chunk(id="c2", text="no emb", session_id="s1", run_id="r1"),
        ]
        with _patch_db(mock_session):
            await store.add(chunks, user_id="u1")
            # 3 次 DDL + 1 次 INSERT
            assert mock_session.execute.call_count == 1

    @pytest.mark.asyncio
    async def test_add_vector_literal_format(self):
        store = PgVectorStore()
        mock_session = AsyncMock()
        chunk = Chunk(id="c1", text="test", session_id="s1", run_id="r1", embedding=[1.0, 2.0, 3.0])
        with _patch_db(mock_session):
            await store.add([chunk], user_id="u1")
            insert_call = mock_session.execute.call_args_list[0]
            params = insert_call[0][1][0]
            assert params["emb"] == "[1.0,2.0,3.0]"

    @pytest.mark.asyncio
    async def test_add_tags_array_format(self):
        store = PgVectorStore()
        mock_session = AsyncMock()
        chunk = Chunk(id="c1", text="test", session_id="s1", run_id="r1",
                       embedding=[0.1] * 1024, tags=["python", "bug"])
        with _patch_db(mock_session):
            await store.add([chunk], user_id="u1")
            insert_call = mock_session.execute.call_args_list[0]
            params = insert_call[0][1][0]
            assert params["tags"] == ["python", "bug"]

    @pytest.mark.asyncio
    async def test_add_empty_tags_format(self):
        store = PgVectorStore()
        mock_session = AsyncMock()
        chunk = Chunk(id="c1", text="test", session_id="s1", run_id="r1", embedding=[0.1] * 1024, tags=[])
        with _patch_db(mock_session):
            await store.add([chunk], user_id="u1")
            insert_call = mock_session.execute.call_args_list[0]
            params = insert_call[0][1][0]
            assert params["tags"] == []

    @pytest.mark.asyncio
    async def test_add_run_id_none_defaults_empty(self):
        store = PgVectorStore()
        mock_session = AsyncMock()
        chunk = Chunk(id="c1", text="test", session_id="s1", run_id=None, embedding=[0.1] * 1024)
        with _patch_db(mock_session):
            await store.add([chunk], user_id="u1")
            insert_call = mock_session.execute.call_args_list[0]
            params = insert_call[0][1][0]
            assert params["rid"] == ""

    @pytest.mark.asyncio
    async def test_add_user_id_and_knowledge_item_metadata(self):
        store = PgVectorStore()
        mock_session = AsyncMock()
        chunk = Chunk(
            id="c1", text="test", session_id="s1", run_id=None,
            embedding=[0.1] * 1024,
            metadata={"knowledge_item_id": "a1", "knowledge_item_name": "手册"},
        )
        with _patch_db(mock_session):
            await store.add([chunk], user_id="u1")
            insert_call = mock_session.execute.call_args_list[0]
            params = insert_call[0][1][0]
            assert params["uid"] == "u1"
            assert params["aid"] == "a1"
            assert '"knowledge_item_name"' in params["meta"]

    # ── search() 测试 ─────────────────────────────────────────────────

    @pytest.mark.asyncio
    async def test_search_basic(self):
        store = PgVectorStore()
        mock_session = AsyncMock()
        mock_result = MagicMock()
        mock_result.fetchall.return_value = [_row("c1", "result text", 0.95)]
        # 3 次 DDL + 仅向量分支（短查询跳过词法分支）
        mock_session.execute = AsyncMock(side_effect=[None, mock_result])
        with _patch_db(mock_session):
            results = await store.search([0.1] * 1024, query_text="hi", user_id="u1", top_k=5)
            assert len(results) == 1
            assert results[0]["text"] == "result text"
            assert results[0]["tags"] == ["tag1"]
            assert results[0]["similarity"] == 0.95
            assert results[0]["session_id"] == "s1"
            assert results[0]["run_id"] == "r1"

    @pytest.mark.asyncio
    async def test_search_user_id_always_filtered(self):
        store = PgVectorStore()
        mock_session = AsyncMock()
        mock_result = MagicMock()
        mock_result.fetchall.return_value = []
        mock_session.execute = AsyncMock(side_effect=[None, mock_result])
        with _patch_db(mock_session):
            await store.search([0.1] * 1024, query_text="hi", user_id="u-42")
            search_call = mock_session.execute.call_args_list[1]
            query = str(search_call[0][0])
            params = search_call[0][1]
            assert "user_id = :uid" in query
            assert params["uid"] == "u-42"

    @pytest.mark.asyncio
    async def test_search_lexical_leg_carries_user_filter(self):
        """OWASP LLM08 #2：pg_trgm 分支必须应用相同的 user_id 过滤。"""
        store = PgVectorStore()
        mock_session = AsyncMock()
        mock_result = MagicMock()
        mock_result.fetchall.return_value = []
        # HNSW 参数 + 向量检索分支 + 词法检索分支
        mock_session.execute = AsyncMock(
            side_effect=[None, mock_result, mock_result]
        )
        with _patch_db(mock_session):
            await store.search(
                [0.1] * 1024, query_text="postgres vector", user_id="u-7", top_k=5
            )
            vec_call = mock_session.execute.call_args_list[1]
            lex_call = mock_session.execute.call_args_list[2]
            assert "user_id = :uid" in str(vec_call[0][0])
            assert "user_id = :uid" in str(lex_call[0][0])
            assert vec_call[0][1]["uid"] == "u-7"
            assert lex_call[0][1]["uid"] == "u-7"
            assert "word_similarity(:q, text) >= :lex_min" in str(lex_call[0][0])
            assert lex_call[0][1]["lex_min"] == 0.3

    @pytest.mark.asyncio
    async def test_search_with_session_id(self):
        store = PgVectorStore()
        mock_session = AsyncMock()
        mock_result = MagicMock()
        mock_result.fetchall.return_value = []
        mock_session.execute = AsyncMock(side_effect=[None, mock_result])
        with _patch_db(mock_session):
            await store.search([0.1] * 1024, query_text="hi", user_id="u1", session_id="s1")
            search_call = mock_session.execute.call_args_list[1]
            query = str(search_call[0][0])
            assert "session_id = :sid" in query

    @pytest.mark.asyncio
    async def test_search_with_tag_filter(self):
        store = PgVectorStore()
        mock_session = AsyncMock()
        mock_result = MagicMock()
        mock_result.fetchall.return_value = []
        mock_session.execute = AsyncMock(side_effect=[None, mock_result])
        with _patch_db(mock_session):
            await store.search([0.1] * 1024, query_text="hi", user_id="u1", tag_filter=["python", "bug"])
            search_call = mock_session.execute.call_args_list[1]
            query = str(search_call[0][0])
            params = search_call[0][1]
            assert "ANY(tags)" in query
            assert params["tag0"] == "python"
            assert params["tag1"] == "bug"

    @pytest.mark.asyncio
    async def test_search_empty_results(self):
        store = PgVectorStore()
        mock_session = AsyncMock()
        mock_result = MagicMock()
        mock_result.fetchall.return_value = []
        mock_session.execute = AsyncMock(side_effect=[None, mock_result])
        with _patch_db(mock_session):
            results = await store.search([0.1] * 1024, query_text="hi", user_id="u1")
            assert results == []

    @pytest.mark.asyncio
    async def test_search_with_min_score_appends_floor(self):
        store = PgVectorStore()
        mock_session = AsyncMock()
        mock_result = MagicMock()
        mock_result.fetchall.return_value = []
        mock_session.execute = AsyncMock(side_effect=[None, mock_result])
        with _patch_db(mock_session):
            await store.search(
                [0.1] * 1024, query_text="hi", user_id="u1", min_score=0.6
            )
            search_call = mock_session.execute.call_args_list[1]
            query = str(search_call[0][0])
            params = search_call[0][1]
            assert "min_score" in query
            assert params["min_score"] == 0.6
            # 下限绑定到向量相似度表达式，而不是裸列
            assert "(1 - (embedding <=> CAST(:emb AS halfvec))) >= :min_score" in query

    @pytest.mark.asyncio
    async def test_search_without_min_score_omits_floor(self):
        store = PgVectorStore()
        mock_session = AsyncMock()
        mock_result = MagicMock()
        mock_result.fetchall.return_value = []
        mock_session.execute = AsyncMock(side_effect=[None, mock_result])
        with _patch_db(mock_session):
            await store.search([0.1] * 1024, query_text="hi", user_id="u1")
            search_call = mock_session.execute.call_args_list[1]
            assert "min_score" not in str(search_call[0][0])

    @pytest.mark.asyncio
    async def test_search_result_with_none_tags(self):
        store = PgVectorStore()
        mock_session = AsyncMock()
        mock_result = MagicMock()
        mock_result.fetchall.return_value = [_row("c1", "text", 0.8, tags=None)]
        mock_session.execute = AsyncMock(side_effect=[None, mock_result])
        with _patch_db(mock_session):
            results = await store.search([0.1] * 1024, query_text="hi", user_id="u1")
            assert results[0]["tags"] == []

    @pytest.mark.asyncio
    async def test_search_carries_knowledge_item_trace(self):
        store = PgVectorStore()
        mock_session = AsyncMock()
        mock_result = MagicMock()
        mock_result.fetchall.return_value = [
            _row("c1", "text", 0.9, knowledge_item_id="a1", metadata={"knowledge_item_name": "手册"})
        ]
        mock_session.execute = AsyncMock(side_effect=[None, mock_result])
        with _patch_db(mock_session):
            results = await store.search([0.1] * 1024, query_text="hi", user_id="u1")
            assert results[0]["knowledge_item_id"] == "a1"
            assert results[0]["metadata"]["knowledge_item_name"] == "手册"

    # ── 混合检索（词法分支 + RRF）测试 ────────────────────────

    @pytest.mark.asyncio
    async def test_search_runs_lexical_leg_for_long_query(self):
        store = PgVectorStore()
        mock_session = AsyncMock()
        vec_result = MagicMock()
        vec_result.fetchall.return_value = [_row("c1", "text", 0.9)]
        lex_result = MagicMock()
        lex_result.fetchall.return_value = [_row("c2", "text", 0.7)]
        # HNSW 参数 + 向量分支 + 词法分支
        mock_session.execute = AsyncMock(
            side_effect=[None, vec_result, lex_result]
        )
        with _patch_db(mock_session):
            results = await store.search([0.1] * 1024, query_text="SKU-2024-001", user_id="u1")
            lex_call = mock_session.execute.call_args_list[2]
            query = str(lex_call[0][0])
            assert "word_similarity" in query
            assert "word_similarity(:q, text) >= :lex_min" in query
            assert len(results) == 2

    @pytest.mark.asyncio
    async def test_search_skips_lexical_leg_for_short_query(self):
        store = PgVectorStore()
        mock_session = AsyncMock()
        vec_result = MagicMock()
        vec_result.fetchall.return_value = []
        mock_session.execute = AsyncMock(side_effect=[None, vec_result])
        with _patch_db(mock_session):
            await store.search([0.1] * 1024, query_text="hi", user_id="u1")
            # HNSW 参数 + 向量分支，共 2 次；词法分支被跳过
            assert mock_session.execute.call_count == 2

    @pytest.mark.asyncio
    async def test_search_runs_lexical_leg_at_min_len_boundary(self):
        """_LEXICAL_MIN_LEN=3 边界：恰 3 字符走词法腿（pg_trgm 至少一个 trigram）。"""
        store = PgVectorStore()
        mock_session = AsyncMock()
        vec_result = MagicMock()
        vec_result.fetchall.return_value = []
        lex_result = MagicMock()
        lex_result.fetchall.return_value = []
        mock_session.execute = AsyncMock(
            side_effect=[None, vec_result, lex_result]
        )
        with _patch_db(mock_session):
            await store.search([0.1] * 1024, query_text="abc", user_id="u1")
            assert mock_session.execute.call_count == 3

    @pytest.mark.asyncio
    async def test_search_skips_lexical_leg_below_min_len_boundary(self):
        """_LEXICAL_MIN_LEN=3 边界：2 字符不走词法腿。"""
        store = PgVectorStore()
        mock_session = AsyncMock()
        vec_result = MagicMock()
        vec_result.fetchall.return_value = []
        mock_session.execute = AsyncMock(side_effect=[None, vec_result])
        with _patch_db(mock_session):
            await store.search([0.1] * 1024, query_text="ab", user_id="u1")
            assert mock_session.execute.call_count == 2

    @pytest.mark.asyncio
    async def test_search_lexical_threshold_follows_min_score(self):
        """词法腿阈值默认 0.3；调用方降低阈值时联动放宽，避免被固定阈值卡死。"""
        store = PgVectorStore()
        mock_session = AsyncMock()
        vec_result = MagicMock()
        vec_result.fetchall.return_value = []
        lex_result = MagicMock()
        lex_result.fetchall.return_value = []
        mock_session.execute = AsyncMock(
            side_effect=[None, vec_result, lex_result]
        )
        with _patch_db(mock_session):
            await store.search(
                [0.1] * 1024,
                query_text="SKU-2024-001",
                user_id="u1",
                min_score=0.1,
            )
            lex_call = mock_session.execute.call_args_list[2]
            assert "word_similarity(:q, text) >= :lex_min" in str(lex_call[0][0])
            assert lex_call[0][1]["lex_min"] == 0.1

    @pytest.mark.asyncio
    async def test_rrf_fuses_legs_by_rank(self):
        vec_leg = [
            {"id": "a", "text": "a", "similarity": 0.9},
            {"id": "b", "text": "b", "similarity": 0.8},
        ]
        lex_leg = [
            {"id": "b", "text": "b", "similarity": 0.7},
            {"id": "c", "text": "c", "similarity": 0.6},
        ]
        fused = _rrf_fuse([vec_leg, lex_leg], top_k=2)
        ids = [r["id"] for r in fused]
        # b 同时出现在两个分支中 -> RRF 分数最高
        assert ids == ["b", "a"]

    def test_rrf_respects_top_k(self):
        legs = [[{"id": f"c{i}", "text": str(i)} for i in range(10)]]
        fused = _rrf_fuse(legs, top_k=3)
        assert len(fused) == 3

    def test_rrf_uses_k_60(self):
        """RRF 融合常量 k 钉死在 60：rank 1 得 1/61，rank 2 得 1/62。"""
        leg = [[{"id": "a", "text": "a"}, {"id": "b", "text": "b"}]]
        fused = _rrf_fuse(leg, top_k=2)
        assert fused[0]["score"] == pytest.approx(1 / 61)
        assert fused[1]["score"] == pytest.approx(1 / 62)

    # ── clear_knowledge_item() / clear_session() 测试 ──────────────────────────

    @pytest.mark.asyncio
    async def test_clear_knowledge_item(self):
        store = PgVectorStore()
        mock_session = AsyncMock()
        with _patch_db(mock_session):
            await store.clear_knowledge_item("a1")
            delete_call = mock_session.execute.call_args_list[0]
            query = str(delete_call[0][0])
            params = delete_call[0][1]
            assert "DELETE FROM vector_chunks" in query
            assert "knowledge_item_id = ANY(:aids)" in query
            assert params["aids"] == ["a1"]

    @pytest.mark.asyncio
    async def test_clear_knowledge_items_batch_skips_empty(self):
        """空 id 列表不得访问数据库。"""
        store = PgVectorStore()
        mock_session = AsyncMock()
        with _patch_db(mock_session):
            await store.clear_knowledge_items([])
            mock_session.execute.assert_not_called()

    @pytest.mark.asyncio
    async def test_clear_session(self):
        store = PgVectorStore()
        mock_session = AsyncMock()
        with _patch_db(mock_session):
            await store.clear_session("s1")
            # _ensure_table 中 3 次 DDL + clear_session 中 1 次 DELETE
            assert mock_session.execute.call_count == 1
            assert mock_session.commit.call_count == 1

    @pytest.mark.asyncio
    async def test_clear_session_query(self):
        store = PgVectorStore()
        mock_session = AsyncMock()
        with _patch_db(mock_session):
            await store.clear_session("session-abc")
            delete_call = mock_session.execute.call_args_list[0]
            query = str(delete_call[0][0])
            params = delete_call[0][1]
            assert "DELETE FROM vector_chunks" in query
            assert params["sid"] == "session-abc"

    # ── 请求路径不再发 DDL（mock 会话，非真实 DB） ────────────────────

    @pytest.mark.asyncio
    async def test_add_touches_no_ddl(self):
        mock_session = AsyncMock()
        chunk = Chunk(id="c1", text="test", session_id="s1", run_id="r1", embedding=[0.1] * 1024)
        with _patch_db(mock_session):
            await PgVectorStore().add([chunk], user_id="u1")
        sqls = " ".join(str(c[0][0]) for c in mock_session.execute.call_args_list)
        assert "CREATE " not in sqls

    @pytest.mark.asyncio
    async def test_search_touches_no_ddl(self):
        mock_session = AsyncMock()
        mock_result = MagicMock()
        mock_result.fetchall.return_value = []
        mock_session.execute = AsyncMock(return_value=mock_result)
        with _patch_db(mock_session):
            await PgVectorStore().search([0.1] * 1024, query_text="hi", user_id="u1")
        sqls = " ".join(str(c[0][0]) for c in mock_session.execute.call_args_list)
        assert "CREATE " not in sqls


class TestSearchFormat:
    def test_dimension_constant(self):
        """默认维度取 halfvec 的索引上限 4000（Qwen3 系列原生 4096 可降维到 4000）。"""
        import rag.rag_store as store_mod

        assert store_mod.EMBEDDING_DIM == 4000
