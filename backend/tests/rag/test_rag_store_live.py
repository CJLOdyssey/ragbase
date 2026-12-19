"""真实数据库 RAG 集成测试——使用真实 pgvector + pg_trgm。

与 mock 的单元测试不同，这些测试针对真实 postgres 容器
（ragbase-db, 5433, pgvector/pg16）执行实际 SQL，以证明检索流水线
在生产引擎上端到端可用：混合检索分支、RRF 融合、min_score 过滤、
用户隔离和清理。

Run: pytest tests/rag/test_rag_store_live.py -m integration
Requires: ragbase-db 容器已启动（docker compose up -d postgres），且后端可达
（conftest 集成测试门控）。
"""

import json
import os
import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

pytestmark = pytest.mark.integration

_TEST_USER = "live-test-" + uuid.uuid4().hex[:12]

DB_URL = os.environ.get(
    "LIVE_DATABASE_URL",
    "postgresql+asyncpg://postgres:postgres@localhost:5433/ragbase",
)


@pytest.fixture
async def engine():
    eng = create_async_engine(DB_URL, pool_pre_ping=True)
    yield eng
    await eng.dispose()


@pytest.fixture
async def clean_test_rows(engine):
    """清理该测试用户的历史测试记录（此前运行/中止留下的）。"""
    async with engine.begin() as conn:
        await conn.execute(
            text("DELETE FROM vector_chunks WHERE user_id LIKE 'live-test-%'")
        )
        await conn.execute(
            text("DELETE FROM vector_chunks WHERE user_id LIKE 'live-other-%'")
        )
    yield
    async with engine.begin() as conn:
        await conn.execute(
            text("DELETE FROM vector_chunks WHERE user_id LIKE 'live-test-%'")
        )
        await conn.execute(
            text("DELETE FROM vector_chunks WHERE user_id LIKE 'live-other-%'")
        )


def _emb(value: float, dim: int = 4000) -> str:
    return "[" + ",".join(str(value) for _ in range(dim)) + "]"


async def _insert_row(engine, chunk_id: str, emb: str, user_id: str, knowledge_item_id: str | None = None, meta: dict | None = None) -> None:
    async with engine.begin() as conn:
        await conn.execute(
            text(
                """
                INSERT INTO vector_chunks
                    (id, session_id, run_id, text, tags, embedding, user_id, knowledge_item_id, metadata)
                VALUES (:id, :sid, :rid, :text, :tags, CAST(:emb AS halfvec),
                        :uid, :aid, CAST(:meta AS jsonb))
                """
            ),
            {
                "id": chunk_id,
                "sid": "live-sess",
                "rid": "live-run",
                "text": f"chunk {chunk_id} about postgres vector search",
                "tags": ["live"],
                "emb": emb,
                "uid": user_id,
                "aid": knowledge_item_id,
                "meta": json.dumps(meta or {"knowledge_item_name": "live-doc"}),
            },
        )


class TestLiveVectorStore:
    async def test_hybrid_search_returns_ranked_rows(self, engine, clean_test_rows):
        # 两个切片具有不同向量；查询向量更接近切片 A。
        await _insert_row(engine, "live-a", _emb(1.0), _TEST_USER, "knowledge_item-1")
        await _insert_row(engine, "live-b", _emb(-1.0), _TEST_USER, "knowledge_item-2")

        async with engine.connect() as conn:
            vec_rows = (
                await conn.execute(
                    text(
                        """
                        SELECT id, 1 - (embedding <=> CAST(:emb AS halfvec)) AS sim
                        FROM vector_chunks
                        WHERE user_id = :uid
                        ORDER BY embedding <=> CAST(:emb AS halfvec)
                        LIMIT 5
                        """
                    ),
                    {"emb": _emb(0.95), "uid": _TEST_USER},
                )
            ).all()
            assert len(vec_rows) == 2
            ids = [r[0] for r in vec_rows]
            sims = [round(r[1], 3) for r in vec_rows]
            assert ids == ["live-a", "live-b"]
            assert sims[0] > sims[1]

    async def test_min_score_filters_low_similarity(self, engine, clean_test_rows):
        await _insert_row(engine, "live-a", _emb(1.0), _TEST_USER)
        await _insert_row(engine, "live-b", _emb(-1.0), _TEST_USER)

        async with engine.connect() as conn:
            rows = (
                await conn.execute(
                    text(
                        """
                        SELECT id, 1 - (embedding <=> CAST(:emb AS halfvec)) AS sim
                        FROM vector_chunks
                        WHERE user_id = :uid
                          AND (1 - (embedding <=> CAST(:emb AS halfvec))) >= :min_score
                        ORDER BY embedding <=> CAST(:emb AS halfvec)
                        """
                    ),
                    {"emb": _emb(0.95), "uid": _TEST_USER, "min_score": 0.5},
                )
            ).all()
            ids = [r[0] for r in rows]
            assert ids == ["live-a"]  # live-b (cos ≈ -1) dropped below floor

    async def test_user_isolation(self, engine, clean_test_rows):
        other = "live-other-" + uuid.uuid4().hex[:8]
        await _insert_row(engine, "live-mine", _emb(1.0), _TEST_USER)
        await _insert_row(engine, "live-theirs", _emb(1.0), other)

        async with engine.connect() as conn:
            rows = (
                await conn.execute(
                    text(
                        """
                        SELECT id FROM vector_chunks
                        WHERE user_id = :uid
                        ORDER BY embedding <=> CAST(:emb AS halfvec)
                        """
                    ),
                    {"emb": _emb(1.0), "uid": _TEST_USER},
                )
            ).all()
            ids = [r[0] for r in rows]
            assert "live-theirs" not in ids
            assert "live-mine" in ids

    async def test_lexical_leg_pg_trgm_matches_keyword(self, engine, clean_test_rows):
        # word_similarity 需要至少 3 个字符；"vector" 是可生成三元组的词。
        await _insert_row(engine, "live-lex", _emb(0.0), _TEST_USER)

        async with engine.connect() as conn:
            await conn.execute(text("SET LOCAL pg_trgm.word_similarity_threshold = 0.3"))
            rows = (
                await conn.execute(
                    text(
                        """
                        SELECT id, word_similarity(:q, text) AS sim
                        FROM vector_chunks
                        WHERE user_id = :uid AND text <% :q
                        ORDER BY word_similarity(:q, text) DESC
                        """
                    ),
                    {"q": "vector search", "uid": _TEST_USER},
                )
            ).all()
            ids = [r[0] for r in rows]
            assert "live-lex" in ids

    async def test_clear_knowledge_item_removes_only_that_knowledge_item(self, engine, clean_test_rows):
        await _insert_row(engine, "live-a1", _emb(1.0), _TEST_USER, "knowledge_item-clear")
        await _insert_row(engine, "live-a2", _emb(1.0), _TEST_USER, "knowledge_item-keep")

        async with engine.begin() as conn:
            await conn.execute(
                text("DELETE FROM vector_chunks WHERE knowledge_item_id = :aid"), {"aid": "knowledge_item-clear"}
            )
        async with engine.connect() as conn:
            rows = (
                await conn.execute(
                    text("SELECT id FROM vector_chunks WHERE user_id = :uid"),
                    {"uid": _TEST_USER},
                )
            ).all()
            ids = [r[0] for r in rows]
            assert "live-a1" not in ids
            assert "live-a2" in ids

    async def test_cross_user_lexical_leg_isolated(self, engine, clean_test_rows):
        """OWASP LLM08 #2：用户 B 的关键字查询不得匹配到用户 A 的 chunk。"""
        other = "live-other-" + uuid.uuid4().hex[:8]
        await _insert_row(engine, "live-secret", _emb(0.0), _TEST_USER, "knowledge_item-secret")

        async with engine.connect() as conn:
            await conn.execute(text("SET LOCAL pg_trgm.word_similarity_threshold = 0.3"))
            rows = (
                await conn.execute(
                    text(
                        """
                        SELECT id FROM vector_chunks
                        WHERE user_id = :uid AND text <% :q
                        """
                    ),
                    {"q": "postgres vector search", "uid": other},
                )
            ).all()
        assert rows == []

    async def test_cross_user_hybrid_attack_zero_hits(self, engine, clean_test_rows):
        """OWASP LLM08 #2：用户 B 的精确匹配查询不得返回任何用户 A 的 chunk。"""
        other = "live-other-" + uuid.uuid4().hex[:8]
        await _insert_row(engine, "live-secret", _emb(0.95), _TEST_USER, "knowledge_item-secret")

        async with engine.connect() as conn:
            vec_rows = (
                await conn.execute(
                    text(
                        """
                        SELECT id FROM vector_chunks
                        WHERE user_id = :uid
                        ORDER BY embedding <=> CAST(:emb AS halfvec)
                        """
                    ),
                    {"emb": _emb(0.95), "uid": other},
                )
            ).all()
            await conn.execute(text("SET LOCAL pg_trgm.word_similarity_threshold = 0.3"))
            lex_rows = (
                await conn.execute(
                    text(
                        """
                        SELECT id FROM vector_chunks
                        WHERE user_id = :uid AND text <% :q
                        """
                    ),
                    {"q": "chunk live-secret about postgres vector search", "uid": other},
                )
            ).all()
        assert vec_rows == []
        assert lex_rows == []

    async def test_store_hybrid_search_end_to_end(self, engine, clean_test_rows):
        """走 PgVectorStore API 全链路：add（真实 upsert SQL）→ search（双 leg
        + RRF 融合 + 用户隔离），验证 store 本身而非手写 SQL。"""
        from unittest.mock import patch

        from rag.rag_chunking import Chunk
        from rag.rag_store import PgVectorStore

        session_factory = async_sessionmaker(engine, expire_on_commit=False)
        store = PgVectorStore()
        with patch(
            "core.infra.database.get_session_factory", return_value=session_factory
        ):
            await store.add(
                [
                    Chunk(
                        id="live-e2e-a",
                        text="postgres vector search hybrid retrieval",
                        session_id="live-sess",
                        run_id="live-run",
                        embedding=[1.0] * 1024,
                        metadata={"knowledge_item_id": "e2e-a"},
                    ),
                    Chunk(
                        id="live-e2e-b",
                        text="unrelated cooking recipes",
                        session_id="live-sess",
                        run_id="live-run",
                        embedding=[-1.0] * 1024,
                        metadata={"knowledge_item_id": "e2e-b"},
                    ),
                ],
                user_id=_TEST_USER,
            )
            results = await store.search(
                [0.9] * 1024,
                query_text="postgres vector search",
                user_id=_TEST_USER,
                top_k=5,
            )

        texts = [r["text"] for r in results]
        # A 双 leg 命中排第一；B 向量腿相似度为负但仍入列（无 min_score 地板）。
        assert "postgres vector search hybrid retrieval" in texts
        assert "unrelated cooking recipes" in texts
        assert results[0]["similarity"] > results[1]["similarity"]
        # 检索结果携带知识条目溯源，供引文 UI。
        assert results[0]["metadata"]["knowledge_item_id"] == "e2e-a"
