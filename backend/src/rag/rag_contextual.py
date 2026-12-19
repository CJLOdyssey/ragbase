"""上下文检索（Contextual Retrieval）——Anthropic 提出的提升 RAG 准确率的技术。

在嵌入之前，为每个分块前置一段由 LLM 生成的简短文档级上下文摘要。Anthropic 的
研究表明这样可将检索失败率降低 67%（无关分块从 5.17% → 1.67%）。

上下文前缀与分块文本一同嵌入（获得更好的语义匹配），但原始文本会保留在 metadata 中，
用于展示和 LLM 上下文注入。
"""

from __future__ import annotations

import asyncio
import os
import time
from typing import Any

from core.infra.logging_config import get_logger
from core.infra.metrics import (
    llm_request_duration_seconds,
    llm_requests_total,
    llm_tokens_total,
    retrieval_leg_duration_seconds,
)
from core.infra.retry_policy import is_retryable_exception, retry_delay_seconds
from core.infra.safe_http import safe_request

logger = get_logger(__name__)

# 上下文前缀的目标长度——短到不会稀释块自身的信号，
# 又长到足以让向量带上文档级语义。
_CONTEXT_MAX_WORDS = int(os.environ.get("CONTEXTUAL_MAX_WORDS", "80"))

# 上下文生成预留的 LLM 预算——每批块调用一次。
_CONTEXT_LLM_TIMEOUT = int(os.environ.get("CONTEXTUAL_LLM_TIMEOUT", "90"))
# 每批多少个分块；过多会超出模型窗口，过少会放大调用次数
_CONTEXT_BATCH_SIZE = max(1, int(os.environ.get("CONTEXTUAL_BATCH_SIZE", "20")))
# 同时在外呼的批次数上限；默认保守值，避免触发 provider 限流
_CONTEXT_LLM_RETRIES = max(0, int(os.environ.get("CONTEXTUAL_LLM_RETRIES", "2")))
_CONTEXT_RETRY_BASE_SECONDS = float(os.environ.get("CONTEXTUAL_RETRY_BASE_SECONDS", "0.5"))
_CONTEXT_MAX_PARALLEL_BATCHES = max(
    1, int(os.environ.get("CONTEXTUAL_MAX_PARALLEL_BATCHES", "4"))
)


def build_context_prefix_prompt(
    document_text: str,
    chunks: list[str],
) -> str:
    """构建用于为每个分块生成上下文前缀的 LLM 提示词。

    提示词要求给出简洁的文档级摘要（1-2 句），帮助在分块孤立出现时消除歧义——
    例如它属于哪个文件、哪个主题、文档的哪一节。
    """
    # 截断文档以适配 LLM 上下文窗口——前 2000 个字符通常
    # 已包含标题、目录和关键章节。
    truncated_doc = document_text[:2000]
    if len(document_text) > 2000:
        truncated_doc += "\n...[truncated]..."

    # 批量处理块以减少 LLM 调用——每个块各生成一段上下文。
    numbered_chunks = "\n".join(
        f"[{i}] {c[:200]}{'...' if len(c) > 200 else ''}"
        for i, c in enumerate(chunks)
    )

    return (
        f"You are generating document-level context prefixes for RAG retrieval.\n\n"
        f"DOCUMENT (first 2000 chars):\n```\n{truncated_doc}\n```\n\n"
        f"CHUNKS TO CONTEXTUALIZE:\n{numbered_chunks}\n\n"
        f"Task: For each chunk, write a 1-sentence context prefix that would "
        f"help someone understand where this chunk comes from in the document. "
        f"Include the document title/subject and section topic. "
        f"Max {_CONTEXT_MAX_WORDS} words per prefix.\n\n"
        f"Respond ONLY with a JSON array of strings, one per chunk, "
        f"in the same order. No explanation.\n"
        f'Example: ["This document is about X. This chunk covers Y.", ...]'
    )


def parse_context_response(
    response_text: str, expected_count: int
) -> list[str]:
    """将 LLM 响应解析为上下文前缀列表。

    处理 JSON 数组响应；若 JSON 解码失败，则回退为逐行解析。
    """
    import json

    text = response_text.strip()
    # 若存在 Markdown 代码围栏则去除
    if text.startswith("```"):
        lines = text.split("\n")
        text = "\n".join(lines[1:-1] if lines[-1].strip() == "```" else lines[1:])

    try:
        parsed = json.loads(text)
        if isinstance(parsed, list):
            # 将每个前缀截断到最大词数
            result = []
            for p in parsed[:expected_count]:
                words = str(p).split()
                if len(words) > _CONTEXT_MAX_WORDS:
                    p = " ".join(words[:_CONTEXT_MAX_WORDS])
                result.append(p)
            # LLM 返回数量不足时用空字符串补齐
            while len(result) < expected_count:
                result.append("")
            return result
    except (json.JSONDecodeError, TypeError):
        logger.warning("Context response not valid JSON, falling back to line split")

    # 回退：按换行符切分
    lines = [ln.strip().strip('"').strip("'") for ln in text.split("\n") if ln.strip()]
    result = []
    for line in lines[:expected_count]:
        words = line.split()
        if len(words) > _CONTEXT_MAX_WORDS:
            line = " ".join(words[:_CONTEXT_MAX_WORDS])
        result.append(line)
    while len(result) < expected_count:
        result.append("")
    return result


async def generate_context_prefixes(
    document_text: str,
    chunk_texts: list[str],
    api_key: str,
    model: str | None = None,
    base_url: str | None = None,
    stats: dict[str, Any] | None = None,
) -> list[str]:
    """为一批分块生成文档级上下文前缀。

    使用与 RAG 生成流水线相同的 LLM 提供方。
    每个分块返回一个前缀——单批失败时该批返回空字符串；
    同时把总批次数/失败批次数/最后错误写入 ``stats``，供索引层决定是否中止。
    """
    if not chunk_texts:
        return []

    if not api_key:
        logger.warning("Contextual retrieval skipped: no API key")
        return [""] * len(chunk_texts)

    # 分块数多时一次塞进提示词会超出模型窗口，按批请求；
    # 批次并发以信号量限流，兼顾索引速度与 provider 配额。
    failures = 0
    last_error = ""
    semaphore = asyncio.Semaphore(_CONTEXT_MAX_PARALLEL_BATCHES)

    async def _prefixes_for_batch(batch_no: int, batch: list[str]) -> list[str]:
        nonlocal failures, last_error
        prompt = build_context_prefix_prompt(document_text, batch)
        started = time.perf_counter()
        async with semaphore:
            try:
                attempts = _CONTEXT_LLM_RETRIES + 1
                for attempt in range(attempts):
                    try:
                        # 阻塞的 HTTP 调用放到线程池，避免占住事件循环
                        return await asyncio.to_thread(
                            _request_prefixes, prompt, api_key, model, base_url, len(batch)
                        )
                    except Exception as exc:
                        if attempt >= attempts - 1 or not is_retryable_exception(exc):
                            raise
                        delay = retry_delay_seconds(
                            exc, attempt, base_seconds=_CONTEXT_RETRY_BASE_SECONDS
                        )
                        logger.info(
                            "Contextual retrieval: batch %d retry %d/%d after %.1fs: %s",
                            batch_no,
                            attempt + 1,
                            attempts - 1,
                            delay,
                            str(exc).splitlines()[0][:160],
                        )
                        await asyncio.sleep(delay)
                raise RuntimeError("context prefix retry loop exhausted")  # pragma: no cover
            except Exception as exc:
                failures += 1
                last_error = (str(exc).strip().splitlines() or [type(exc).__name__])[0][:200]
                logger.exception(
                    "Contextual retrieval: batch %d failed (%d chunks) — prefixes left empty",
                    batch_no,
                    len(batch),
                )
                return [""] * len(batch)
            finally:
                retrieval_leg_duration_seconds.labels(leg="contextual_prefix").observe(
                    time.perf_counter() - started
                )

    batches = [
        chunk_texts[start : start + _CONTEXT_BATCH_SIZE]
        for start in range(0, len(chunk_texts), _CONTEXT_BATCH_SIZE)
    ]
    results = await asyncio.gather(
        *(_prefixes_for_batch(i + 1, batch) for i, batch in enumerate(batches))
    )
    prefixes = [
        prefix
        for batch, batch_prefixes in zip(batches, results, strict=True)
        for prefix in batch_prefixes[: len(batch)]
    ]

    if stats is not None:
        stats["total_batches"] = len(batches)
        stats["failed_batches"] = failures
        stats["last_error"] = last_error
    if failures:
        logger.warning(
            "Contextual retrieval: %d of %d batches failed, prefix coverage may drop",
            failures,
            len(batches),
        )
    return prefixes


def _request_prefixes(
    prompt: str,
    api_key: str,
    model: str | None,
    base_url: str | None,
    expected_count: int,
) -> list[str]:
    """在线程池中请求 LLM 并解析出每个分块的上下文前缀。"""
    import json

    if not base_url or not base_url.strip():
        raise RuntimeError("LLM endpoint unavailable: base_url not configured")
    if not model or not model.strip():
        raise RuntimeError("LLM model not configured")
    provider_model = model
    url = base_url.rstrip("/") + "/chat/completions"

    body = {
        "model": provider_model,
        "messages": [{"role": "user", "content": prompt}],
        "temperature": 0.3,
        "max_tokens": 2000,
    }

    payload = json.dumps(body).encode("utf-8")
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }

    started = time.perf_counter()
    status = "error"
    try:
        response = safe_request(
            "POST",
            url,
            headers=headers,
            content=payload,
            timeout=_CONTEXT_LLM_TIMEOUT,
        )
        result = json.loads(response.read().decode("utf-8"))
        response_text = result["choices"][0]["message"]["content"]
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
        return parse_context_response(response_text, expected_count)
    finally:
        llm_requests_total.labels(model=provider_model, status=status).inc()
        llm_request_duration_seconds.labels(model=provider_model).observe(
            time.perf_counter() - started
        )


def apply_context_prefixes(
    chunks: list[Any],
    prefixes: list[str],
) -> None:
    """将上下文前缀应用到分块。

    - 将前缀前置到 ``chunk.text`` 用于嵌入（向量空间）。
    - 将原始文本存入 ``chunk.metadata["original_text"]`` 用于展示。
    - 将前缀存入 ``chunk.metadata["context_prefix"]`` 以保证透明可追溯。
    """
    for chunk, prefix in zip(chunks, prefixes, strict=True):
        if not prefix:
            continue
        # 保留原文，供展示与 LLM 上下文使用；已存在 original_text（如 QA
        # 阶段写入的原文）时不得覆盖
        metadata = chunk.metadata if isinstance(chunk.metadata, dict) else {}
        metadata.setdefault("original_text", chunk.text)
        metadata["context_prefix"] = prefix
        chunk.metadata = metadata
        # 为嵌入前置上下文——向量捕捉的正是这部分内容
        chunk.text = f"{prefix}\n\n{chunk.text}"
