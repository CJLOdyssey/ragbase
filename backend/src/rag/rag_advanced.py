"""高级检索策略 —— Query Decomposition 与 HyDE。

Query Decomposition：
    将复杂查询拆分为子查询，分别检索后合并结果。适用于需要
    不同检索路径的多事实问题（例如 "What's the auth flow AND
    the deployment process?"）。

HyDE（Hypothetical Document Embeddings）：
    通过 LLM 生成假设性答案，将其向量化，再用该向量进行
    检索。假设性答案与真实文档共享语义空间，可提升抽象
    查询的召回率。
"""

from __future__ import annotations

import asyncio
import json
import os
import time
from typing import Any

from core.infra.logging_config import get_logger
from core.infra.metrics import (
    llm_request_duration_seconds,
    llm_requests_total,
    llm_tokens_total,
)
from core.infra.retry_policy import is_retryable_exception, retry_delay_seconds
from core.infra.safe_http import safe_request

logger = get_logger(__name__)

_DECOMPOSE_MAX_SUB_QUERIES = int(os.environ.get("DECOMPOSE_MAX_SUB_QUERIES", "4"))
_ADVANCED_LLM_RETRIES = max(0, int(os.environ.get("ADVANCED_LLM_RETRIES", "2")))
_ADVANCED_RETRY_BASE_SECONDS = float(os.environ.get("ADVANCED_RETRY_BASE_SECONDS", "0.5"))
_HYDE_PROMPT_TEMPLATE = (
    "Write a short, factual passage (3-5 sentences) that would answer "
    "the following question.  Do NOT hallucinate — only write what you "
    "know to be true.  If you're unsure, write a general overview.\n\n"
    "Question: {query}"
)


async def _llm_chat(
    prompt: str,
    api_key: str,
    model: str | None = None,
    base_url: str | None = None,
    max_tokens: int = 500,
    temperature: float = 0.3,
) -> str:
    """通过 OpenAI 兼容 API 进行最简 LLM 聊天调用。

    HTTP 部分放到线程池，避免阻塞事件循环。
    """
    return await asyncio.to_thread(
        _llm_chat_sync, prompt, api_key, model, base_url, max_tokens, temperature
    )


def _llm_chat_sync(
    prompt: str,
    api_key: str,
    model: str | None = None,
    base_url: str | None = None,
    max_tokens: int = 500,
    temperature: float = 0.3,
) -> str:
    """在线程池中执行的阻塞式聊天请求。"""
    if not base_url or not base_url.strip():
        raise RuntimeError("LLM endpoint unavailable: base_url not configured")
    if not model or not model.strip():
        raise RuntimeError("LLM model not configured")
    provider_model = model
    url = base_url.rstrip("/") + "/chat/completions"

    body = {
        "model": provider_model,
        "messages": [{"role": "user", "content": prompt}],
        "temperature": temperature,
        "max_tokens": max_tokens,
    }

    payload = json.dumps(body).encode("utf-8")
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }

    started = time.perf_counter()
    status = "error"
    try:
        attempts = _ADVANCED_LLM_RETRIES + 1
        for attempt in range(attempts):
            try:
                response = safe_request(
                    "POST",
                    url,
                    headers=headers,
                    content=payload,
                    timeout=30,
                )
                result = json.loads(response.read().decode("utf-8"))
                content: str = result["choices"][0]["message"]["content"]
                break
            except Exception as exc:
                if attempt >= attempts - 1 or not is_retryable_exception(exc):
                    raise
                delay = retry_delay_seconds(
                    exc, attempt, base_seconds=_ADVANCED_RETRY_BASE_SECONDS
                )
                logger.info(
                    "Advanced LLM call retry %d/%d after %.1fs: %s",
                    attempt + 1,
                    attempts - 1,
                    delay,
                    str(exc).splitlines()[0][:160],
                )
                time.sleep(delay)
        status = "success"
        usage = result.get("usage") or {}
        prompt_tokens = usage.get("prompt_tokens", 0)
        completion_tokens = usage.get("completion_tokens", 0)
        if prompt_tokens:
            llm_tokens_total.labels(model=provider_model, type="prompt").inc(prompt_tokens)
        if completion_tokens:
            llm_tokens_total.labels(
                model=provider_model, type="completion"
            ).inc(completion_tokens)
        return content.strip()
    finally:
        llm_requests_total.labels(model=provider_model, status=status).inc()
        llm_request_duration_seconds.labels(model=provider_model).observe(
            time.perf_counter() - started
        )


# ── 查询分解 ──────────────────────────────────────────────────────

_DECOMPOSE_PROMPT = (
    "Break the following query into {n} independent sub-queries that "
    "together fully answer it.  Return ONLY a JSON array of strings.\n\n"
    "Query: {query}\n\n"
    "Example: [\"sub-query 1\", \"sub-query 2\"]"
)


async def decompose_query(
    query: str,
    api_key: str,
    model: str | None = None,
    base_url: str | None = None,
    max_sub_queries: int = _DECOMPOSE_MAX_SUB_QUERIES,
) -> list[str]:
    """将复杂查询拆解为相互独立的子查询。

    失败或无需拆解（短/简单查询）时返回 [original_query]。
    始终包含原始查询，因此即使拆解失败，单跳检索仍可
    工作。
    """
    # 短查询跳过问题拆解——不值得额外调用一次 LLM。
    if len(query.split()) < 8:
        return [query]

    prompt = _DECOMPOSE_PROMPT.format(n=max_sub_queries, query=query)

    try:
        response = await _llm_chat(prompt, api_key, model, base_url)
        # 从响应中解析 JSON 数组
        text = response.strip()
        if text.startswith("```"):
            lines = text.split("\n")
            text = "\n".join(lines[1:-1] if lines[-1].strip() == "```" else lines[1:])
        parsed = json.loads(text)
        if isinstance(parsed, list) and parsed:
            sub_queries = [str(q).strip() for q in parsed if str(q).strip()]
            # 始终包含原始查询以保证召回
            if query not in sub_queries:
                sub_queries.append(query)
            return sub_queries[:max_sub_queries + 1]
    except Exception:
        logger.exception("Query decomposition failed — falling back to original query")

    return [query]


# ── HyDE（假设性文档嵌入） ─────────────────────────────────────────────────────────────────────

async def generate_hyde(
    query: str,
    api_key: str,
    model: str | None = None,
    base_url: str | None = None,
) -> str | None:
    """为 HyDE 检索生成假设性文档（答案）。

    失败时返回 None —— 调用方应回退到原始查询。
    """
    prompt = _HYDE_PROMPT_TEMPLATE.format(query=query)
    try:
        return await _llm_chat(prompt, api_key, model, base_url, max_tokens=200, temperature=0.7)
    except Exception:
        logger.exception("HyDE generation failed")
        return None


# ── 组合检索辅助函数 ────────────────────────────────────────────────

async def retrieve_with_advanced_strategies(
    query: str,
    search_fn: Any,
    api_key: str,
    model: str | None = None,
    base_url: str | None = None,
    use_decomposition: bool = True,
    use_hyde: bool = True,
    embed_fn: Any = None,
    rerank_fn: Any = None,
    final_top_k: int | None = None,
    **search_kwargs: Any,
) -> list[dict[str, Any]]:
    """使用高级策略（拆解 + HyDE）检索。

    一次提问的扇出分三段：拆解与 HyDE 生成并发；所有待检索文本批量嵌入一次；
    子查询检索用 ``asyncio.gather`` 一波并发；合并去重后统一重排一次。

    ``embed_fn``/``rerank_fn`` 缺省时保持「每条子查询各自嵌入、各自重排」的默认语义，
    调用方只需传入检索函数即可复用拆解与 HyDE 流程。
    """
    started = time.perf_counter()
    sub_queries: list[str] = [query]
    hyde_text: str | None = None
    decompose_ms = 0
    hyde_ms = 0

    async def _timed_decompose() -> tuple[list[str], int]:
        began = time.perf_counter()
        items = await decompose_query(query, api_key, model, base_url)
        return items, int((time.perf_counter() - began) * 1000)

    async def _timed_hyde() -> tuple[str | None, int]:
        began = time.perf_counter()
        text = await generate_hyde(query, api_key, model, base_url)
        return text, int((time.perf_counter() - began) * 1000)

    if use_hyde and use_decomposition:
        (hyde_text, hyde_ms), (sub_queries, decompose_ms) = await asyncio.gather(
            _timed_hyde(), _timed_decompose()
        )
    elif use_hyde:
        hyde_text, hyde_ms = await _timed_hyde()
    elif use_decomposition:
        sub_queries, decompose_ms = await _timed_decompose()

    texts: list[str] = []
    if hyde_text:
        texts.append(hyde_text)
    texts.extend(sub_queries)

    embed_ms = 0
    embeddings: list[list[float]] | None = None
    if embed_fn is not None and texts:
        began = time.perf_counter()
        try:
            vectors = await embed_fn(list(texts))
            if isinstance(vectors, list) and len(vectors) == len(texts):
                embeddings = vectors
            else:
                logger.warning(
                    "Batch embedding size mismatch: %d texts", len(texts)
                )
        except Exception:
            logger.exception(
                "Batch embedding failed — falling back to per-route embedding"
            )
        embed_ms = int((time.perf_counter() - began) * 1000)

    async def _search_one(index: int, text: str) -> list[dict[str, Any]]:
        kwargs = dict(search_kwargs)
        if embeddings is not None:
            kwargs["query_embedding"] = embeddings[index]
        rows: list[dict[str, Any]] = await search_fn(text, **kwargs)
        return rows

    search_started = time.perf_counter()
    batch = await asyncio.gather(
        *(_search_one(index, text) for index, text in enumerate(texts)),
        return_exceptions=True,
    )
    search_ms = int((time.perf_counter() - search_started) * 1000)

    all_results: dict[str, dict[str, Any]] = {}
    failures = 0
    for text, outcome in zip(texts, batch, strict=False):
        if isinstance(outcome, BaseException):
            failures += 1
            logger.warning(
                "Sub-query retrieval failed: %s", text[:80], exc_info=outcome
            )
            continue
        for r in outcome:
            rid = r.get("id", "")
            if rid not in all_results or r.get("score", 0) > all_results[rid].get("score", 0):
                all_results[rid] = r

    merged = sorted(all_results.values(), key=lambda r: r.get("score", 0), reverse=True)
    limit = final_top_k if final_top_k is not None else search_kwargs.get("top_k", 5)
    rerank_ms = 0
    reranked = merged
    if rerank_fn is not None and merged and len(merged) > limit:
        began = time.perf_counter()
        try:
            ordered = await rerank_fn(query, merged, limit)
            if isinstance(ordered, list) and ordered:
                reranked = ordered
        except Exception:
            logger.exception("Merged rerank failed — keeping score order")
        rerank_ms = int((time.perf_counter() - began) * 1000)

    logger.info(
        "advanced retrieval: routes=%d failed=%d decompose_ms=%d hyde_ms=%d "
        "embed_ms=%d search_ms=%d rerank_ms=%d total_ms=%d batch_embed=%s reranked=%s",
        len(texts),
        failures,
        decompose_ms,
        hyde_ms,
        embed_ms,
        search_ms,
        rerank_ms,
        int((time.perf_counter() - started) * 1000),
        embeddings is not None,
        rerank_fn is not None,
    )
    return reranked[:limit]
