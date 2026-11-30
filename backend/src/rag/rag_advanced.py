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

import json
import os
import urllib.request
from typing import Any

from core.infra.logging_config import get_logger

logger = get_logger(__name__)

_DECOMPOSE_MAX_SUB_QUERIES = int(os.environ.get("DECOMPOSE_MAX_SUB_QUERIES", "4"))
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
    """通过 OpenAI 兼容 API 进行最简 LLM 聊天调用。"""
    provider_model = model or "deepseek-ai/DeepSeek-V3"
    url = (base_url or "https://api.siliconflow.cn/v1") + "/chat/completions"

    body = {
        "model": provider_model,
        "messages": [{"role": "user", "content": prompt}],
        "temperature": temperature,
        "max_tokens": max_tokens,
    }

    payload = json.dumps(body).encode("utf-8")
    req = urllib.request.Request(url, data=payload, method="POST")
    req.add_header("Authorization", f"Bearer {api_key}")
    req.add_header("Content-Type", "application/json")

    with urllib.request.urlopen(req, timeout=30) as resp:  # nosec B310
        result = json.loads(resp.read().decode("utf-8"))

    content: str = result["choices"][0]["message"]["content"]
    return content.strip()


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
    # Skip decomposition for short queries — not worth the LLM call.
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


# ── HyDE ─────────────────────────────────────────────────────────────────────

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


# ── Combined retrieval helper ────────────────────────────────────────────────

async def retrieve_with_advanced_strategies(
    query: str,
    search_fn: Any,
    api_key: str,
    model: str | None = None,
    base_url: str | None = None,
    use_decomposition: bool = True,
    use_hyde: bool = True,
    **search_kwargs: Any,
) -> list[dict[str, Any]]:
    """使用高级策略（拆解 + HyDE）进行检索。

    这是包装现有搜索函数的高层编排器：
    1. 将查询拆解为子查询（若足够复杂）
    2. 为原始查询生成 HyDE（若启用）
    3. 对每个子查询 + HyDE 查询执行检索
    4. 按 chunk id 合并去重结果，保留最高分
    """
    all_results: dict[str, dict[str, Any]] = {}

    # HyDE: generate hypothetical answer and retrieve with it
    if use_hyde:
        hyde_text = await generate_hyde(query, api_key, model, base_url)
        if hyde_text:
            try:
                hyde_results = await search_fn(hyde_text, **search_kwargs)
                for r in hyde_results:
                    rid = r.get("id", "")
                    if rid not in all_results or r.get("score", 0) > all_results[rid].get("score", 0):
                        all_results[rid] = r
            except Exception:
                logger.exception("HyDE retrieval failed")

    # 查询分解：对每个子查询分别检索
    sub_queries = [query]
    if use_decomposition:
        sub_queries = await decompose_query(query, api_key, model, base_url)

    for sq in sub_queries:
        try:
            results = await search_fn(sq, **search_kwargs)
            for r in results:
                rid = r.get("id", "")
                if rid not in all_results or r.get("score", 0) > all_results[rid].get("score", 0):
                    all_results[rid] = r
        except Exception:
            logger.exception("Sub-query retrieval failed: %s", sq[:80])

    # 按分数降序排序
    merged = sorted(all_results.values(), key=lambda r: r.get("score", 0), reverse=True)
    top_k = search_kwargs.get("top_k", 5)
    return merged[:top_k]
