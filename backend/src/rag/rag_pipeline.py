"""RAG 流水线：分析 → 分块 → 嵌入 → 向量库 → 检索。

流水线阶段：
  1.  分析并预处理会话内容
  2.  语义分块
  3.  文本向量化（DashScope text-embedding-v3）
  4.  存入 pgvector
  5.  新输入到来时：向量化查询
  6.  混合检索（标签匹配 + 通过 pgvector 计算余弦相似度）
  7.  将结果注入 LLM 上下文

生产环境技术栈：
  - 嵌入：Alibaba DashScope（text-embedding-v3）
  - 向量数据库：PostgreSQL + pgvector 扩展
"""

import asyncio
import time
from collections.abc import Awaitable
from typing import Any, cast

from core.infra.logging_config import get_logger
from core.infra.metrics import (
    rerank_calls_total,
    rerank_duration_seconds,
    retrieval_leg_duration_seconds,
)

from rag.rag_chunking import semantic_chunk
from rag.rag_embedding import EMBEDDING_MODEL, EmbeddingProvider
from rag.rag_store import PgVectorStore

logger = get_logger(__name__)


async def _timed_leg(leg: str, work: Awaitable[Any]) -> Any:
    """记录一个检索阶段的耗时，不改变阶段返回内容。"""
    started = time.perf_counter()
    try:
        return await work
    finally:
        retrieval_leg_duration_seconds.labels(leg=leg).observe(
            time.perf_counter() - started
        )


def _display_text(result: dict[str, Any]) -> str:
    """从搜索结果中提取用于展示的文本。

    上下文检索将原始（未加前缀的）文本存放在 metadata["original_text"] 中。
    存在时，将其用于 LLM 上下文和引用——上下文前缀仅用于嵌入语义。
    """
    meta: dict[str, Any] = result.get("metadata") or {}
    original = meta.get("original_text")
    if isinstance(original, str) and original:
        return original
    text = result.get("text", "")
    return str(text)


# ── Process-level state（只放无用户状态的对象） ────────────────────────────

_vector_store = PgVectorStore()


def get_vector_store() -> PgVectorStore:
    """返回进程级向量库。

    向量库本身不带用户凭证，按 ``user_id`` 过滤发生在 SQL 层，因此可以
    安全地在进程内共享。任何与「用谁的 key/模型」有关的状态都不得放进
    模块变量——那正是跨用户复用配置的成因。
    """
    return _vector_store


async def resolve_embedding_provider(
    user_id: str, preferred_model: str | None = None
) -> EmbeddingProvider | None:
    """按用户解析嵌入提供方，每次返回新实例，绝不缓存。

    返回 ``None`` 表示该用户没有可用的嵌入配置：调用方应降级（返回空
    上下文/无来源），而不是借用他人密钥。不允许跨请求复用实例——缓存
    会在用户换 key 或换模型后把旧配置永久钉住。
    """
    from repository.keys import get_embedding_config

    cfg = await get_embedding_config(user_id=user_id, preferred_model=preferred_model)
    if cfg is None or not isinstance(cfg.get("api_key"), str) or not cfg["api_key"]:
        logger.warning(
            "embedding provider unavailable | user=%s | model_hint=%s",
            user_id,
            preferred_model,
        )
        return None
    provider = EmbeddingProvider(
        api_key=cfg["api_key"],
        model=cfg["model"] or EMBEDDING_MODEL,
        base_url=cfg["base_url"],
    )
    logger.info(
        "embedding provider | user=%s | model=%s", user_id, provider.model
    )
    return provider


async def ingest_session_messages(
    session_id: str,
    run_id: str,
    messages: list[dict[str, Any]],
    user_id: str = "anonymous",
    provider: EmbeddingProvider | None = None,
) -> None:
    """将对话消息摄取到 pgvector 存储。

    1. 拼接消息 → 文本
    2. 语义分块
    3. 用 DashScope 嵌入
    4. 存入 pgvector（标记所属用户）

    ``provider`` 缺省时按 ``user_id`` 就地解析一次；调用方传同一个实例
    可避免同轮检索与入库重复查配置。
    """
    text = "\n".join(m.get("content", "") for m in messages if m.get("content"))
    if not text.strip():
        return

    chunks = semantic_chunk(text, session_id=session_id, run_id=run_id)
    if not chunks:
        return

    if provider is None:
        provider = await resolve_embedding_provider(user_id)
    if provider is None:
        logger.warning("Embedding provider not configured — skipping RAG ingestion")
        return
    texts = [c.text for c in chunks]
    embeddings = await provider.embed(texts)
    for chunk, emb in zip(chunks, embeddings, strict=False):
        chunk.embedding = emb

    await _vector_store.add(chunks, user_id=user_id)
    logger.info("RAG: ingested %d chunks for session %s", len(chunks), session_id)


RERANK_CANDIDATES = 20  # 交叉编码器重排到 top_k 之前先多召回一些候选

# 向量腿相似度下限：低于此值的命中不进入上下文。防止
# 语料无真实匹配时垃圾分块污染 LLM 提示词
# （Azure 建议：设置最小阈值排除低分结果）。
DEFAULT_MIN_SCORE = 0.45


async def retrieve_context(
    query: str,
    user_id: str,
    session_id: str | None = None,
    tags: list[str] | None = None,
    knowledge_item_ids: list[str] | None = None,
    top_k: int = 5,
    rerank: bool = False,
    min_score: float | None = DEFAULT_MIN_SCORE,
    provider: EmbeddingProvider | None = None,
) -> str:
    """为用户查询检索相关上下文。

    1. 嵌入查询
    2. 混合搜索（HNSW ‖ pg_trgm + RRF），按 user_id 过滤
    3. 可选：用交叉编码器将候选重排至 top_k
    4. 返回带资源溯源、格式化好的上下文供 LLM 使用
    """
    results = await _search_results(
        query=query,
        user_id=user_id,
        session_id=session_id,
        tags=tags,
        knowledge_item_ids=knowledge_item_ids,
        top_k=top_k,
        rerank=rerank,
        min_score=min_score,
        provider=provider,
    )
    if not results:
        return ""

    return _format_results(results)


def _format_results(results: list[dict[str, Any]]) -> str:
    """将检索结果格式化成带来源溯源的 LLM 上下文字符串。

    单块按 CONTEXT_BLOCK_CHARS 截断，整体受 CONTEXT_TOTAL_CHARS 约束，
    超出预算的低分块整块丢弃。
    """
    from core.context_budget import (
        CONTEXT_BLOCK_CHARS,
        CONTEXT_TOTAL_CHARS,
        join_within_budget,
    )

    parts = []
    for r in results:
        tag_str = f" [{', '.join(r['tags'])}]" if r["tags"] else ""
        knowledge_item_str = _knowledge_item_label(r["metadata"]) or ""
        display = _display_text(r)
        # 混合检索下 similarity 可能是余弦也可能是词相似度，统一用融合分展示
        score = r.get("rrf_score", r["similarity"])
        parts.append(f"--- [相关度: {score:.2f}]{knowledge_item_str}{tag_str} ---\n{display}")

    context, dropped = join_within_budget(
        parts, total_limit=CONTEXT_TOTAL_CHARS, block_limit=CONTEXT_BLOCK_CHARS
    )
    if dropped:
        logger.info("context budget: dropped %d of %d chunks", dropped, len(parts))
    return context


async def retrieve_results_and_context(
    query: str,
    user_id: str,
    session_id: str | None = None,
    tags: list[str] | None = None,
    knowledge_item_ids: list[str] | None = None,
    top_k: int = 5,
    rerank: bool = False,
    min_score: float | None = DEFAULT_MIN_SCORE,
    provider: EmbeddingProvider | None = None,
) -> tuple[str, list[dict[str, Any]]]:
    """一次检索同时返回 LLM 上下文与结构化引用。"""
    results = await _search_results(
        query=query,
        user_id=user_id,
        session_id=session_id,
        tags=tags,
        knowledge_item_ids=knowledge_item_ids,
        top_k=top_k,
        rerank=rerank,
        min_score=min_score,
        provider=provider,
    )
    sources = [
        {
            "knowledge_item_id": r.get("knowledge_item_id"),
            "knowledge_item_name": (r.get("metadata") or {}).get("knowledge_item_name"),
            "text": _display_text(r),
            "similarity": r["similarity"],
        }
        for r in results
    ]
    return _format_results(results), sources


async def retrieve_sources(
    query: str,
    user_id: str,
    session_id: str | None = None,
    tags: list[str] | None = None,
    knowledge_item_ids: list[str] | None = None,
    top_k: int = 5,
    rerank: bool = False,
    min_score: float | None = DEFAULT_MIN_SCORE,
    retrieval_method: str = "hybrid",
    provider: EmbeddingProvider | None = None,
) -> list[dict[str, Any]]:
    """面向引用 UI 的结构化检索——与 retrieve_context 使用同一流水线。

    返回按 RRF 分数排序的分块级来源：{knowledge_item_id, knowledge_item_name, text, similarity}。
    LLM 上下文仍是纯文本；本函数是与之对应的可审计版本
    （NVIDIA：“将响应与其引用一并记录”）。
    """
    results = await _search_results(
        query=query,
        user_id=user_id,
        session_id=session_id,
        tags=tags,
        knowledge_item_ids=knowledge_item_ids,
        top_k=top_k,
        rerank=rerank,
        min_score=min_score,
        retrieval_method=retrieval_method,
        provider=provider,
    )
    return [
        {
            "knowledge_item_id": r.get("knowledge_item_id"),
            "knowledge_item_name": (r.get("metadata") or {}).get("knowledge_item_name"),
            "text": _display_text(r),
            "similarity": r["similarity"],
        }
        for r in results
    ]


async def _search_results(
    query: str,
    user_id: str,
    session_id: str | None = None,
    tags: list[str] | None = None,
    knowledge_item_ids: list[str] | None = None,
    top_k: int = 5,
    rerank: bool = False,
    min_score: float | None = DEFAULT_MIN_SCORE,
    retrieval_method: str = "hybrid",
    query_embedding: list[float] | dict[str | None, list[float]] | None = None,
    provider: EmbeddingProvider | None = None,
) -> list[dict[str, Any]]:
    """共享的检索核心：嵌入 → 混合搜索 → 可选重排。

    混合模型语料：查询针对每个不同的嵌入组（索引时记录的 ``embed_model`` 标记）
    各嵌入一次，因此向量只会在此自身的空间内比较。分组结果按 RRF 分数合并——
    这是一种跨模型的排序启发式；启用重排后，交叉编码器可恢复统一的度量尺度。

    ``query_embedding`` 供上层编排器预先批量算好的向量：单组时传 list；多组时
    传 ``{embed_model: vector}`` 字典按组复用（避免逐组重复嵌入）。字典中缺失
    的组仍会就地解析配置并单条嵌入。

    ``provider`` 是本请求持有的嵌入提供方；``None`` 时按 ``user_id`` 就地
    解析一次。无论哪条路径，都不会读取模块级状态。
    """
    store = _vector_store
    groups = await _timed_leg(
        "embed_model_groups",
        store.embed_model_groups(
            user_id, session_id=session_id, tag_filter=tags, knowledge_item_ids=knowledge_item_ids
        ),
    )
    if not groups:
        return []

    candidate_k = RERANK_CANDIDATES if rerank else top_k

    if len(groups) == 1:
        vector: list[float]
        if retrieval_method == "lexical":
            vector = []
        elif query_embedding is not None:
            # 单组：list 直接用；字典取 None/唯一 model 键。
            if isinstance(query_embedding, dict):
                vector = query_embedding.get(None) or next(
                    iter(query_embedding.values())
                )
            else:
                vector = query_embedding
        else:
            if provider is None:
                provider = await resolve_embedding_provider(user_id)
            if provider is None:
                return []
            vector = await _timed_leg("query_embedding", provider.embed_query(query))
        results: list[dict[str, Any]] = await _timed_leg(
            "vector_search",
            store.search(
                vector,
                query_text=query,
                user_id=user_id,
                session_id=session_id,
                tag_filter=tags,
                knowledge_item_ids=knowledge_item_ids,
                top_k=candidate_k,
                min_score=min_score,
                method=retrieval_method,
            ),
        )
    else:
        # 延迟导入：repository.keys 位于 rag 导入链末端。
        from repository.keys import get_embedding_config

        # 多组：优先复用上层按 model 预计算的向量；其余组的配置解析与
        # 查询嵌入并发执行，避免逐组串行外呼（N 组 × 30s 超时）。
        precomputed = (
            query_embedding if isinstance(query_embedding, dict) else {}
        )

        async def _cohort_vector(model: str | None) -> list[float] | None:
            if retrieval_method == "lexical":
                return []
            if model in precomputed:
                return precomputed[model]
            cfg = await get_embedding_config(
                user_id=user_id, preferred_model=model
            )
            if cfg is None or cfg["api_key"] is None:
                logger.warning("no embedding config for cohort %r — skipped", model)
                return None
            cohort_provider = EmbeddingProvider(
                api_key=cfg["api_key"],
                model=cfg["model"] or EMBEDDING_MODEL,
                base_url=cfg["base_url"],
            )
            try:
                return cast(
                    list[float],
                    await _timed_leg(
                        "query_embedding", cohort_provider.embed_query(query)
                    ),
                )
            except Exception:
                logger.exception(
                    "query embedding failed for %r — group skipped", model
                )
                return None

        vectors = await asyncio.gather(*(_cohort_vector(m) for m in groups))

        async def _cohort_search(
            model: str | None, vector: list[float] | None
        ) -> list[dict[str, Any]]:
            if vector is None:
                return []
            return cast(
                list[dict[str, Any]],
                await _timed_leg(
                    "vector_search",
                    store.search(
                        vector,
                        query_text=query,
                        user_id=user_id,
                        session_id=session_id,
                        tag_filter=tags,
                        knowledge_item_ids=knowledge_item_ids,
                        top_k=candidate_k,
                        min_score=min_score,
                        embed_model=model,
                        embed_model_filter=True,
                        method=retrieval_method,
                    ),
                ),
            )

        search_results = await asyncio.gather(
            *(_cohort_search(m, v) for m, v in zip(groups, vectors, strict=True))
        )
        merged = [row for rows in search_results for row in rows]
        results = sorted(merged, key=lambda r: r["score"], reverse=True)[:candidate_k]

    # 统一阈值语义：混合/词法/语义结果都按对外展示的 similarity 做最终过滤，
    # 保证前端阈值与后端召回口径一致（包括降低阈值时的词法分支）。
    if min_score is not None:
        results = [
            row
            for row in results
            if row.get("similarity") is not None
            and float(row["similarity"]) >= float(min_score)
        ]

    if results and rerank and len(results) > top_k:
        results = await _timed_leg(
            "rerank", _rerank_results(query, results, top_k, user_id)
        )
    return results


async def _rerank_results(
    query: str, results: list[dict[str, Any]], top_k: int, user_id: str
) -> list[dict[str, Any]]:
    """使用该用户配置的交叉编码器对结果重排；不可用时不执行任何操作。"""
    from repository.keys import get_rerank_config

    from rag.rag_rerank import RerankProvider

    cfg = await get_rerank_config(user_id=user_id)
    if cfg is None or cfg["api_key"] is None:
        return results
    provider = RerankProvider(
        api_key=cfg["api_key"], base_url=cfg["base_url"], model=cfg["model"]
    )
    started = time.perf_counter()
    status = "error"
    try:
        indices = await provider.rerank(
            query, [r["text"] for r in results], top_n=top_k
        )
        status = "success"
    except Exception as exc:  # noqa: BLE001 — rerank 故障降级为向量原始排序，不得中断检索链路
        # 降级而不是失败：rerank 只是「重排」，它挂掉不该让整条检索链路失败——
        # 否则知识库已命中的上下文会全部丢失（用户看到的是「没查到」）。
        # 保留向量检索的原始排序直接返回。
        rerank_calls_total.labels(status="error").inc()
        logger.warning(
            "rerank 不可用，降级为向量检索原始排序 | model=%s | error=%s",
            cfg.get("model"), exc,
        )
        return results
    finally:
        rerank_duration_seconds.labels(status=status).observe(
            time.perf_counter() - started
        )
    rerank_calls_total.labels(status="success").inc()
    # 防御性地丢弃越界下标——提供方的缺陷不应让检索直接崩溃，
    # 最多是排序结果变短。
    return [results[idx] for idx in indices if 0 <= idx < len(results)]


async def retrieve_context_advanced(
    query: str,
    user_id: str,
    session_id: str | None = None,
    tags: list[str] | None = None,
    knowledge_item_ids: list[str] | None = None,
    top_k: int = 5,
    rerank: bool = False,
    min_score: float | None = DEFAULT_MIN_SCORE,
    use_decomposition: bool = True,
    use_hyde: bool = True,
    provider: EmbeddingProvider | None = None,
) -> str:
    """使用高级策略检索（查询分解 + HyDE）。

    当高级策略失败或被禁用时，回退到标准检索。额外的 LLM 调用是有界的：
    分解最多增加 1 次调用，HyDE 增加 1 次调用，二者均在 30s 超时。
    """
    from repository.keys import get_llm_config

    from rag.rag_advanced import retrieve_with_advanced_strategies

    # 拆解/HyDE 是 LLM 对话调用，使用 llm 能力密钥，不借用嵌入密钥
    cfg = await get_llm_config(user_id=user_id)
    if cfg is None or cfg["api_key"] is None:
        # 无可用密钥 — 回退到标准检索
        return await retrieve_context(
            query,
            user_id,
            session_id,
            tags,
            knowledge_item_ids,
            top_k,
            rerank,
            min_score,
            provider=provider,
        )

    embed_provider = provider
    if embed_provider is None:
        embed_provider = await resolve_embedding_provider(user_id)

    per_route_k = RERANK_CANDIDATES if rerank else top_k

    async def _embed_fn(texts: list[str]) -> list[list[float]]:
        """供编排器一次性批量计算的查询向量。"""
        if embed_provider is None:
            raise RuntimeError("embedding provider unavailable")
        return await embed_provider.embed(list(texts), kind="query")

    async def _rerank_fn(
        q: str, candidates: list[dict[str, Any]], limit: int
    ) -> list[dict[str, Any]]:
        """对合并后的候选做单次重排。"""
        return await _rerank_results(q, candidates, limit, user_id)

    async def _search_fn(
        q: str,
        **kwargs: Any,
    ) -> list[dict[str, Any]]:
        """为高级编排器对 _search_results 的轻量封装。"""
        return await _search_results(
            query=q,
            user_id=user_id,
            session_id=session_id,
            tags=tags,
            knowledge_item_ids=knowledge_item_ids,
            top_k=kwargs.get("top_k", per_route_k),
            rerank=False,
            min_score=min_score,
            query_embedding=kwargs.get("query_embedding"),
            provider=embed_provider,
        )

    try:
        results = await retrieve_with_advanced_strategies(
            query=query,
            search_fn=_search_fn,
            api_key=cfg["api_key"],
            model=cfg.get("model"),
            base_url=cfg.get("base_url"),
            use_decomposition=use_decomposition,
            use_hyde=use_hyde,
            embed_fn=_embed_fn,
            rerank_fn=_rerank_fn if rerank else None,
            final_top_k=top_k,
            top_k=per_route_k,
        )
    except Exception:
        logger.exception("Advanced retrieval failed — falling back to standard")
        results = await _search_results(
            query=query,
            user_id=user_id,
            session_id=session_id,
            tags=tags,
            knowledge_item_ids=knowledge_item_ids,
            top_k=top_k,
            rerank=rerank,
            min_score=min_score,
            provider=embed_provider,
        )

    if not results:
        return ""

    return _format_results(results)


def _knowledge_item_label(metadata: dict[str, Any]) -> str:
    """Format source trace: [知识条目: 名称] when the chunk came from an knowledge_item."""
    name = (metadata or {}).get("knowledge_item_name")
    return f" [知识条目: {name}]" if name else ""
