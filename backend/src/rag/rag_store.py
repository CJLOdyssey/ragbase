"""用于 RAG 流水线的 pgvector + pg_trgm 混合向量库。

表结构（alembic 基线迁移创建，embedding 使用 halfvec）：
vector_chunks (id, session_id, run_id, text, tags,
embedding halfvec(EMBEDDING_DIM), user_id, knowledge_item_id, metadata,
embed_model, enabled, embedded_at)。

检索为混合式：HNSW 余弦分支（pgvector）‖ pg_trgm 词相似度分支（GIN），
通过倒数排名融合（Reciprocal Rank Fusion，k=60）合并——来自 pgvector 官方
hybrid_search/rrf.py 示例的模式。user_id 是每次搜索的强制过滤条件：分块按
所有者隔离，绝不会跨用户泄露。
"""

import asyncio
import json
import os
from collections.abc import Sequence
from typing import Any

from core.env import env_int
from core.infra.logging_config import get_logger
from sqlalchemy import text

from rag.rag_chunking import Chunk
from rag.rag_embedding import EMBEDDING_DIM
from rag.rag_store_curation import CurationMixin, _vector_literal
from rag.rag_vector_type import INDEX_OPS, MAX_INDEX_DIM, PG_TYPE

logger = get_logger(__name__)

_RRF_K = 60
_LEXICAL_MIN_LEN = 3  # 字符数不足一个三元组时 pg_trgm 的匹配效果会退化
# 单条 SQL 的向量行数上限：避免 2000 × 4000 维一次性下发压垮驱动/数据库。
VECTOR_INSERT_BATCH_SIZE = max(1, env_int("VECTOR_INSERT_BATCH_SIZE", 100))

# HNSW 候选池大小；后过滤命中率低时靠迭代扫描继续向下取
_HNSW_EF_SEARCH = max(40, env_int("HNSW_EF_SEARCH", 100))
_HNSW_ITERATIVE = os.environ.get("HNSW_ITERATIVE_SCAN", "relaxed_order")


async def _tune_hnsw(session: Any) -> None:
    """为本次查询设置 HNSW 参数；未安装索引时静默跳过。"""
    try:
        await session.execute(
            text(
                "SELECT set_config('hnsw.ef_search', :ef, true), "
                "set_config('hnsw.iterative_scan', :it, true)"
            ),
            {"ef": str(_HNSW_EF_SEARCH), "it": _HNSW_ITERATIVE},
        )
    except Exception:
        logger.debug("hnsw tuning skipped", exc_info=True)

# 表结构是进程级事实：建表只在进程内做一次，请求路径不再发 DDL
_schema_ready = False
_schema_locks: dict[int, asyncio.Lock] = {}


def _schema_lock() -> asyncio.Lock:
    """取当前事件循环对应的锁，避免跨循环复用同一把锁。"""
    loop = asyncio.get_running_loop()
    lock = _schema_locks.get(id(loop))
    if lock is None:
        lock = asyncio.Lock()
        _schema_locks[id(loop)] = lock
    return lock


async def _bootstrap_schema() -> None:
    """表不存在时才建扩展、表与向量索引；已存在则不发任何 DDL。"""
    from core.infra.database import get_session_factory

    factory = get_session_factory()
    async with factory() as session:
        existing = (
            await session.execute(text("SELECT to_regclass('vector_chunks')"))
        ).scalar()
        if existing is not None:
            return

        try:
            await session.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        except Exception:
            logger.warning("pgvector extension not available — install it first")

        await session.execute(
            text(
                f"""
                CREATE TABLE IF NOT EXISTS vector_chunks (
                    id TEXT PRIMARY KEY,
                    session_id TEXT NOT NULL,
                    run_id TEXT,
                    text TEXT NOT NULL,
                    tags TEXT[] DEFAULT '{{}}',
                    embedding {PG_TYPE}({EMBEDDING_DIM}),
                    user_id TEXT NOT NULL DEFAULT '',
                    knowledge_item_id TEXT,
                    metadata JSONB,
                    embed_model TEXT,
                    enabled BOOLEAN NOT NULL DEFAULT TRUE,
                    embedded_at TIMESTAMPTZ
                )
            """
            )
        )

        # halfvec 的 HNSW / IVFFlat 索引上限为 4000 维；超过后建索引会被拒绝，
        # 此时退化为顺序扫描，由启动日志给出明确提示，而不是静默变慢。
        if EMBEDDING_DIM <= MAX_INDEX_DIM:
            try:
                await session.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS idx_vector_chunks_embedding "
                        f"ON vector_chunks USING hnsw (embedding {INDEX_OPS})"
                    )
                )
            except Exception:
                try:
                    await session.execute(
                        text(
                            "CREATE INDEX IF NOT EXISTS idx_vector_chunks_embedding "
                            f"ON vector_chunks USING ivfflat (embedding {INDEX_OPS})"
                        )
                    )
                except Exception:
                    logger.warning("No vector index available — searches will be sequential")
        else:
            logger.warning(
                "embedding dimension %d exceeds pgvector index limit %d — "
                "similarity search falls back to sequential scan; "
                "set EMBEDDING_DIM<=%d if latency matters",
                EMBEDDING_DIM,
                MAX_INDEX_DIM,
                MAX_INDEX_DIM,
            )
        await session.commit()


async def ensure_vector_schema() -> None:
    """进程内初始化一次向量表结构，供启动预热与无 lifespan 的任务调用。"""
    global _schema_ready
    if _schema_ready:
        return
    async with _schema_lock():
        if _schema_ready:
            return
        await _bootstrap_schema()
        _schema_ready = True


class PgVectorStore(CurationMixin):
    """支持混合搜索与按用户隔离的 PostgreSQL 向量库。

    需要：
      CREATE EXTENSION IF NOT EXISTS vector;
      CREATE EXTENSION IF NOT EXISTS pg_trgm;
    """

    async def _ensure_table(self) -> None:
        # 仅保证表可用；实际建表在进程内只会发生一次
        await ensure_vector_schema()

    async def add(
        self,
        chunks: list[Chunk],
        user_id: str,
        *,
        replace_knowledge_item_id: str | None = None,
    ) -> None:
        """插入带嵌入的分块，并标记其所属用户。

        分块 id 是内容哈希（与会话无关），因此同一文本在不同会话重新摄取时会
        命中 ON CONFLICT：session_id 和 run_id 必须以最新插入为准，否则
        ``clear_session`` 会留下绑定到过期会话的孤立行。

        ``replace_knowledge_item_id`` 非空时，在同一事务内先删除该条目旧分块再
        分批写入新分块，保证重建索引对外原子可见；写入按 ``VECTOR_INSERT_BATCH_SIZE``
        分批下发，避免单条 SQL 过大。
        """
        if not chunks and replace_knowledge_item_id is None:
            return
        await self._ensure_table()

        from core.infra.database import get_session_factory

        factory = get_session_factory()

        rows = []
        for chunk in chunks:
            if not chunk.embedding:
                continue
            metadata = chunk.metadata or {}
            rows.append(
                {
                    "id": chunk.id,
                    "sid": chunk.session_id,
                    "rid": chunk.run_id or "",
                    "text": chunk.text,
                    "tags": chunk.tags or [],
                    "emb": _vector_literal(chunk.embedding),
                    "uid": user_id,
                    "aid": metadata.get("knowledge_item_id"),
                    # default=str 兜底：文档元数据可能含 datetime 等非 JSON 类型，
                    # 不能让单个字段类型让整批向量写入失败。
                    "meta": json.dumps(metadata, ensure_ascii=False, default=str),
                    "em": metadata.get("embed_model"),
                }
            )
        if not rows and replace_knowledge_item_id is None:
            return

        insert_sql = text(
            f"""
            INSERT INTO vector_chunks
                (id, session_id, run_id, text, tags, embedding,
                 user_id, knowledge_item_id, metadata, embed_model, embedded_at)
            VALUES (:id, :sid, :rid, :text, :tags,
                    CAST(:emb AS {PG_TYPE}), :uid, :aid, CAST(:meta AS jsonb), :em, NOW())
            ON CONFLICT (id) DO UPDATE
            SET session_id = EXCLUDED.session_id,
                run_id = EXCLUDED.run_id,
                text = EXCLUDED.text,
                tags = EXCLUDED.tags,
                embedding = EXCLUDED.embedding,
                knowledge_item_id = EXCLUDED.knowledge_item_id,
                metadata = EXCLUDED.metadata,
                embed_model = EXCLUDED.embed_model,
                embedded_at = NOW(),
                enabled = TRUE
            WHERE vector_chunks.user_id = EXCLUDED.user_id
              AND vector_chunks.session_id = EXCLUDED.session_id
            """
        )
        try:
            async with factory() as session:
                if replace_knowledge_item_id is not None:
                    await session.execute(
                        text(
                            "DELETE FROM vector_chunks "
                            "WHERE knowledge_item_id = :aid AND user_id = :uid"
                        ),
                        {"aid": replace_knowledge_item_id, "uid": user_id},
                    )
                for start in range(0, len(rows), VECTOR_INSERT_BATCH_SIZE):
                    await session.execute(
                        insert_sql, rows[start : start + VECTOR_INSERT_BATCH_SIZE]
                    )
                # 删除与全部批次写入在同一事务提交：要么整体生效，要么回滚保留旧向量。
                await session.commit()
        except Exception:
            logger.exception("pgvector: store chunks failed (rolled back)")
            raise
        logger.info("pgvector: stored %d chunks", len(rows))

    async def search(
        self,
        query_embedding: list[float],
        query_text: str,
        user_id: str,
        session_id: str | None = None,
        tag_filter: list[str] | None = None,
        knowledge_item_ids: list[str] | None = None,
        top_k: int = 5,
        min_score: float | None = None,
        embed_model: str | None = None,
        embed_model_filter: bool = False,
        method: str = "hybrid",
    ) -> list[dict[str, Any]]:
        """对分块存储进行向量 / 词法 / 混合搜索。

        method：'hybrid'（默认）通过 RRF 融合 HNSW 余弦 ‖ pg_trgm 两个分支；
        'semantic' 仅运行向量分支；'lexical' 仅运行 trgm 分支。

        user_id 为必填——其他所有者的分块永不会成为候选。
        min_score（可选）会丢弃相似度低于下限的向量分支命中——低分分块不会
        进入 RRF 融合。词法分支已受 pg_trgm word_similarity_threshold (0.3) 限制。
        ``embed_model`` + ``embed_model_filter`` 将候选限制为单一嵌入组
        （NULL 匹配没有该标记的旧分块），确保查询向量只与同空间向量比较。
        返回 {text, tags, session_id, run_id, knowledge_item_id, metadata, similarity, score}
        列表，按 RRF 分数降序排列。
        """
        await self._ensure_table()

        from core.infra.database import get_session_factory

        factory = get_session_factory()
        async with factory() as session:
            params: dict[str, Any] = {"uid": user_id}
            where_clauses = _scope_filters(
                params,
                session_id=session_id,
                tag_filter=tag_filter,
                knowledge_item_ids=knowledge_item_ids,
            )
            # 分块与向量解耦后，恢复导入但尚未完成嵌入的分块不可被检索命中。
            where_clauses += ["user_id = :uid", "enabled", "embedding IS NOT NULL"]

            if embed_model_filter:
                if embed_model is None:
                    where_clauses.append("embed_model IS NULL")
                else:
                    where_clauses.append("embed_model = :em")
                    params["em"] = embed_model

            where_sql = " AND ".join(where_clauses)

            emb_str = _vector_literal(query_embedding)

            legs: list[list[dict[str, Any]]] = []

            if method in ("hybrid", "semantic"):
                # HNSW 先取候选再按过滤条件筛选，小用户在大库中会凑不满候选；
                # 开启迭代扫描让索引继续往下取，直到满足 LIMIT
                await _tune_hnsw(session)

                # 仅对向量检索添加 min_score 过滤
                vec_where = where_sql
                vec_params = {**params}
                if min_score is not None:
                    vec_where += (
                        f" AND (1 - (embedding <=> CAST(:emb AS {PG_TYPE}))) >= :min_score"
                    )
                    vec_params["min_score"] = min_score

                vec_rows = await session.execute(
                    text(
                        f"""
                        SELECT id, text, tags, session_id, run_id, knowledge_item_id, metadata,
                               1 - (embedding <=> CAST(:emb AS {PG_TYPE})) AS similarity
                        FROM vector_chunks
                        WHERE {vec_where}
                        ORDER BY embedding <=> CAST(:emb AS {PG_TYPE})
                        LIMIT :vec_k
                    """
                    ),
                    {**vec_params, "emb": emb_str, "vec_k": top_k * 5},
                )
                legs.append(_rows_to_dicts(vec_rows.fetchall()))

            if len(query_text.strip()) >= _LEXICAL_MIN_LEN and method in (
                "hybrid",
                "lexical",
            ):
                # 词法分支的召回下限与调用方阈值联动：降低阈值时不再被
                # pg_trgm 固定的 0.3 卡死；提高阈值时后置统一过滤。
                lexical_threshold = (
                    0.3
                    if min_score is None
                    else max(0.0, min(0.3, float(min_score)))
                )
                lex_rows = await session.execute(
                    text(
                        f"""
                        SELECT id, text, tags, session_id, run_id, knowledge_item_id, metadata,
                               word_similarity(:q, text) AS similarity
                        FROM vector_chunks
                        WHERE {where_sql} AND word_similarity(:q, text) >= :lex_min
                        ORDER BY word_similarity(:q, text) DESC
                        LIMIT :lex_k
                    """
                    ),
                    {
                        **params,
                        "q": query_text.strip(),
                        "lex_k": top_k * 5,
                        "lex_min": lexical_threshold,
                    },
                )
                legs.append(_rows_to_dicts(lex_rows.fetchall()))

        if len(legs) == 1:
            # 单腿检索：按相似度排序（单路排序下 RRF 无意义）；
            # score 与 similarity 保持一致，便于下游合并。
            leg = legs[0]
            sim_key = "vector_similarity" if method == "semantic" else "lexical_similarity"
            for row in leg:
                row["score"] = row["similarity"]
                row[sim_key] = row["similarity"]
                row["rrf_score"] = row["similarity"]
            return sorted(leg, key=lambda r: r["score"], reverse=True)[:top_k]
        return _rrf_fuse(legs, top_k)

    async def embed_model_groups(
        self,
        user_id: str,
        session_id: str | None = None,
        tag_filter: list[str] | None = None,
        knowledge_item_ids: list[str] | None = None,
    ) -> list[str | None]:
        """候选范围内的不同嵌入模型组。

        与索引时记录在分块 metadata 中的信息一致；NULL 涵盖按 KB 绑定之前写入的
        旧分块（也包含会话消息摄取的分块）。
        """
        await self._ensure_table()
        from core.infra.database import get_session_factory

        factory = get_session_factory()
        async with factory() as session:
            params: dict[str, Any] = {"uid": user_id}
            where_clauses = _scope_filters(
                params,
                session_id=session_id,
                tag_filter=tag_filter,
                knowledge_item_ids=knowledge_item_ids,
            )
            where_clauses += ["user_id = :uid", "enabled", "embedding IS NOT NULL"]
            rows = await session.execute(
                text(
                    f"""
                    SELECT DISTINCT embed_model AS em
                    FROM vector_chunks
                    WHERE {" AND ".join(where_clauses)}
                """
                ),
                params,
            )
            return [r[0] for r in rows.fetchall()]

    async def replace_knowledge_item_staged_chunks(
        self,
        rows: list[dict[str, Any]],
        user_id: str,
        knowledge_item_id: str,
    ) -> int:
        """写入可检索前状态的分块（embedding=NULL），并替换条目旧分块。

        ``rows`` 需包含 id/session_id/run_id/text/tags/metadata/enabled；
        与旧分块删除在同一事务内完成，保证恢复导入要么整体替换要么保留旧数据。
        """
        await self._ensure_table()
        from core.infra.database import get_session_factory

        factory = get_session_factory()
        insert_sql = text(
            """
            INSERT INTO vector_chunks
                (id, session_id, run_id, text, tags, embedding, user_id,
                 knowledge_item_id, metadata, embed_model, enabled, embedded_at)
            VALUES (:id, :sid, :rid, :text, :tags, NULL, :uid,
                    :aid, CAST(:meta AS jsonb), NULL, :enabled, NULL)
            ON CONFLICT (id) DO UPDATE
            SET session_id = EXCLUDED.session_id,
                run_id = EXCLUDED.run_id,
                text = EXCLUDED.text,
                tags = EXCLUDED.tags,
                embedding = NULL,
                knowledge_item_id = EXCLUDED.knowledge_item_id,
                metadata = EXCLUDED.metadata,
                embed_model = NULL,
                enabled = EXCLUDED.enabled,
                embedded_at = NULL
            WHERE vector_chunks.user_id = EXCLUDED.user_id
              AND vector_chunks.session_id = EXCLUDED.session_id
            """
        )
        payload = [
            {
                "id": row["id"],
                "sid": row["session_id"],
                "rid": row.get("run_id") or "",
                "text": row["text"],
                "tags": row.get("tags") or [],
                "uid": user_id,
                "aid": knowledge_item_id,
                "meta": json.dumps(row.get("metadata") or {}, ensure_ascii=False, default=str),
                "enabled": bool(row.get("enabled", True)),
            }
            for row in rows
        ]
        async with factory() as session:
            await session.execute(
                text(
                    "DELETE FROM vector_chunks "
                    "WHERE knowledge_item_id = :aid AND user_id = :uid"
                ),
                {"aid": knowledge_item_id, "uid": user_id},
            )
            for start in range(0, len(payload), VECTOR_INSERT_BATCH_SIZE):
                await session.execute(
                    insert_sql, payload[start : start + VECTOR_INSERT_BATCH_SIZE]
                )
            await session.commit()
        logger.info(
            "pgvector: staged %d unembedded chunks | item=%s",
            len(payload), knowledge_item_id,
        )
        return len(payload)

    async def list_unembedded_knowledge_item_chunks(
        self,
        knowledge_item_id: str,
        user_id: str,
        *,
        after_id: str | None = None,
        limit: int = 500,
    ) -> list[dict[str, Any]]:
        """按 id 键集分页列出尚无向量的分块，供断点续跑逐批补齐。"""
        await self._ensure_table()
        from core.infra.database import get_session_factory

        factory = get_session_factory()
        async with factory() as session:
            rows = await session.execute(
                text(
                    """
                    SELECT id, text, tags, metadata, enabled
                    FROM vector_chunks
                    WHERE knowledge_item_id = :aid AND user_id = :uid
                      AND embedding IS NULL
                      AND (:after IS NULL OR id > :after)
                    ORDER BY id
                    LIMIT :lim
                    """
                ),
                {
                    "aid": knowledge_item_id,
                    "uid": user_id,
                    "after": after_id,
                    "lim": max(1, limit),
                },
            )
            return [
                {
                    "id": r[0],
                    "text": r[1],
                    "tags": r[2] if r[2] else [],
                    "metadata": r[3] if r[3] else {},
                    "enabled": bool(r[4]) if r[4] is not None else True,
                }
                for r in rows.fetchall()
            ]

    async def update_chunk_embeddings(
        self,
        updates: list[dict[str, Any]],
        user_id: str,
        knowledge_item_id: str,
    ) -> None:
        """为一批分块补齐向量并记录嵌入模型与嵌入时间（单批事务）。"""
        if not updates:
            return
        await self._ensure_table()
        from core.infra.database import get_session_factory

        factory = get_session_factory()
        update_sql = text(
            f"""
            UPDATE vector_chunks
            SET embedding = CAST(:emb AS {PG_TYPE}),
                embed_model = :em,
                metadata = CAST(:meta AS jsonb),
                embedded_at = NOW()
            WHERE id = :id AND user_id = :uid AND knowledge_item_id = :aid
            """
        )
        async with factory() as session:
            await session.execute(
                update_sql,
                [
                    {
                        "id": row["id"],
                        "emb": _vector_literal(row["embedding"]),
                        "em": row.get("embed_model"),
                        "meta": json.dumps(
                            row.get("metadata") or {}, ensure_ascii=False, default=str
                        ),
                        "uid": user_id,
                        "aid": knowledge_item_id,
                    }
                    for row in updates
                ],
            )
            await session.commit()

    async def clear_knowledge_item(self, knowledge_item_id: str) -> None:
        """删除某个资源的所有分块——用于资源删除与重建索引。"""
        await self.clear_knowledge_items([knowledge_item_id])

    async def clear_knowledge_items(self, knowledge_item_ids: list[str]) -> None:
        """批量删除多个资源的分块（如 KB 范围重绑定的清理）。"""
        if not knowledge_item_ids:
            return
        await self._ensure_table()
        from core.infra.database import get_session_factory

        factory = get_session_factory()
        async with factory() as session:
            await session.execute(
                text("DELETE FROM vector_chunks WHERE knowledge_item_id = ANY(:aids)"),
                {"aids": knowledge_item_ids},
            )
            await session.commit()

    async def list_knowledge_item_chunks(
        self,
        knowledge_item_id: str,
        user_id: str,
        limit: int = 200,
        offset: int = 0,
    ) -> list[dict[str, Any]]:
        """按原文顺序分页列出资源分块——限定所有者。"""
        await self._ensure_table()
        from core.infra.database import get_session_factory

        factory = get_session_factory()
        async with factory() as session:
            rows = await session.execute(
                text(
                    """
                    SELECT id, text, tags, metadata, enabled
                    FROM vector_chunks
                    WHERE knowledge_item_id = :aid AND user_id = :uid
                    ORDER BY
                        CASE
                            WHEN metadata->>'chunk_index' ~ '^[0-9]+$'
                            THEN (metadata->>'chunk_index')::int
                        END NULLS LAST,
                        id
                    LIMIT :lim OFFSET :off
                    """
                ),
                {
                    "aid": knowledge_item_id,
                    "uid": user_id,
                    "lim": limit,
                    "off": offset,
                },
            )
            return [
                {
                    "id": r[0],
                    "text": r[1],
                    "tags": r[2] if r[2] else [],
                    "metadata": r[3] if r[3] else {},
                    "enabled": bool(r[4]) if r[4] is not None else True,
                }
                for r in rows.fetchall()
            ]

    async def count_knowledge_item_chunks(
        self, knowledge_item_id: str, user_id: str
    ) -> int:
        """统计条目当前保留的分块总数（含禁用项），用于人工增删后的索引态联动。"""
        from core.infra.database import get_session_factory

        factory = get_session_factory()
        async with factory() as session:
            row = await session.execute(
                text(
                    "SELECT COUNT(*) FROM vector_chunks "
                    "WHERE knowledge_item_id = :aid AND user_id = :uid"
                ),
                {"aid": knowledge_item_id, "uid": user_id},
            )
            return int(row.scalar() or 0)

    async def clear_session(self, session_id: str) -> None:
        await self._ensure_table()
        from core.infra.database import get_session_factory

        factory = get_session_factory()
        async with factory() as session:
            await session.execute(
                text("DELETE FROM vector_chunks WHERE session_id = :sid"),
                {"sid": session_id},
            )
            await session.commit()


def _scope_filters(
    params: dict[str, Any],
    session_id: str | None,
    tag_filter: list[str] | None,
    knowledge_item_ids: list[str] | None,
) -> list[str]:
    """用于限定范围的分块查询的共享 WHERE 片段；绑定 SQL 参数。

    ``knowledge_item_ids`` 采用三态语义：None = 不过滤，[] = 不匹配任何项，
    非空 = 限定集合。调用方追加 ``user_id = :uid``。
    """
    clauses: list[str] = []
    if session_id:
        clauses.append("session_id = :sid")
        params["sid"] = session_id

    if tag_filter:
        tag_conditions = []
        for i, tag in enumerate(tag_filter):
            param_name = f"tag{i}"
            tag_conditions.append(f":{param_name} = ANY(tags)")
            params[param_name] = tag.lower()
        clauses.append("(" + " OR ".join(tag_conditions) + ")")

    if knowledge_item_ids is not None:
        if not knowledge_item_ids:
            clauses.append("FALSE")
        else:
            clauses.append("knowledge_item_id = ANY(:aids)")
            params["aids"] = knowledge_item_ids
    return clauses


def _rows_to_dicts(rows: Sequence[Any]) -> list[dict[str, Any]]:
    return [
        {
            "id": row[0],
            "text": row[1],
            "tags": row[2] if row[2] else [],
            "session_id": row[3],
            "run_id": row[4],
            "knowledge_item_id": row[5],
            "metadata": row[6] if row[6] else {},
            "similarity": round(float(row[7]), 4),
        }
        for row in rows
    ]


def _rrf_fuse(
    legs: list[list[dict[str, Any]]], top_k: int, k: int = _RRF_K
) -> list[dict[str, Any]]:
    """用倒数排名融合合并各排序分支：sum of 1/(k + rank)。"""
    merged: dict[str, dict[str, Any]] = {}
    for leg_index, leg in enumerate(legs):
        # 第 0 腿是向量（余弦），第 1 腿是词法（pg_trgm），两者的相似度不可直接比较
        sim_key = "vector_similarity" if leg_index == 0 else "lexical_similarity"
        for rank, row in enumerate(leg, start=1):
            entry = merged.setdefault(
                row["id"],
                {**row, "score": 0.0, "_best_similarity": None},
            )
            entry["score"] += 1.0 / (k + rank)
            original_similarity = row.get("similarity")
            entry.setdefault(sim_key, original_similarity)
            if original_similarity is not None and (
                entry["_best_similarity"] is None
                or original_similarity > entry["_best_similarity"]
            ):
                entry["_best_similarity"] = original_similarity

    fused = sorted(merged.values(), key=lambda r: r["score"], reverse=True)[:top_k]
    for row in fused:
        row["rrf_score"] = row["score"]
        # 展示/阈值字段取可比较分支中的最高原始相似度；排序仍以 RRF 融合分为准，
        # 避免混合检索结果沿用“先出现的那条腿”导致相似度口径随召回顺序漂移。
        best_similarity = row.pop("_best_similarity", None)
        if best_similarity is not None:
            row["similarity"] = round(float(best_similarity), 4)
    return fused
