"""问答对提取（processing_mode = "qa"）—— 把分块转写成 Q/A 形式再入库。

与「上下文前缀」同源：复用同一套 OpenAI 兼容 chat completions 通道，
按批调用；单批失败时降级保留原文分块，并通过 stats 暴露失败批次数，由索引层明确处理。
"""

from __future__ import annotations

import asyncio
import json
import os
import re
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

_QA_LLM_TIMEOUT = int(os.environ.get("QA_LLM_TIMEOUT", "120"))
_QA_BATCH_SIZE = max(1, int(os.environ.get("QA_BATCH_SIZE", "5")))
_QA_MAX_PARALLEL_BATCHES = max(1, int(os.environ.get("QA_MAX_PARALLEL_BATCHES", "3")))
_QA_LLM_RETRIES = max(0, int(os.environ.get("QA_LLM_RETRIES", "2")))
_QA_RETRY_BASE_SECONDS = float(os.environ.get("QA_RETRY_BASE_SECONDS", "0.5"))
_QA_MAX_QUESTION_CHARS = 500
_QA_MAX_ANSWER_CHARS = 2000


def build_qa_prompt(chunk_texts: list[str]) -> str:
    """构建让 LLM 为每个分块抽取一组问答对的提示词。"""
    numbered = "\n\n".join(
        f"[{i}] {text[:1500]}{'...' if len(text) > 1500 else ''}"
        for i, text in enumerate(chunk_texts)
    )
    return (
        "你是知识库问答对抽取器。为下面每个文本块生成一组可直接用于检索的问答对。\n\n"
        f"文本块：\n{numbered}\n\n"
        "要求：\n"
        "1. 问题必须能在该文本块内找到明确答案，不要编造信息；\n"
        "2. 问题要像用户真实会问的句子，覆盖该块的核心事实；\n"
        f"3. 问题不超过 {_QA_MAX_QUESTION_CHARS} 字，答案不超过 {_QA_MAX_ANSWER_CHARS} 字；\n"
        f"4. 严格按顺序返回，共 {len(chunk_texts)} 组；无法抽取的用空字符串占位。\n\n"
        '只返回 JSON 数组，元素形如 {"question": "...", "answer": "..."}，不要任何解释。'
    )


def build_custom_qa_prompt(template: str, chunk_texts: list[str]) -> str:
    """按用户自定义的 QA 引导词拼装提示词：``{{text}}`` 处替换为待拆分文本。"""
    body = "\n\n".join(chunk_texts)
    if "{{text}}" in template:
        return template.replace("{{text}}", body)
    return f"{template}\n\n{body}"


_QA_PAIR_RE = re.compile(
    r"Q\s*\d*\s*[:：]\s*(.+?)\s*\n\s*A\s*\d*\s*[:：]\s*(.+?)(?=\n\s*Q\s*\d*\s*[:：]|\Z)",
    re.DOTALL,
)


def parse_qa_response(response_text: str, expected_count: int) -> list[tuple[str, str]]:
    """解析 LLM 响应为 (question, answer) 列表，长度对齐 ``expected_count``。"""
    text = response_text.strip()
    if text.startswith("```"):
        lines = text.split("\n")
        text = "\n".join(lines[1:-1] if lines[-1].strip() == "```" else lines[1:])

    pairs: list[tuple[str, str]] = []
    try:
        parsed = json.loads(text)
        if isinstance(parsed, list):
            for item in parsed[:expected_count]:
                if not isinstance(item, dict):
                    pairs.append(("", ""))
                    continue
                question = str(item.get("question") or "").strip()[:_QA_MAX_QUESTION_CHARS]
                answer = str(item.get("answer") or "").strip()[:_QA_MAX_ANSWER_CHARS]
                pairs.append((question, answer))
    except (json.JSONDecodeError, TypeError):
        # 自定义引导词按 Q1/A1 文本格式输出时，退回按问答标记解析。
        for question, answer in _QA_PAIR_RE.findall(text):
            pairs.append(
                (
                    question.strip()[:_QA_MAX_QUESTION_CHARS],
                    answer.strip()[:_QA_MAX_ANSWER_CHARS],
                )
            )
        if not pairs:
            logger.warning("QA response not valid JSON, keeping text chunks")

    while len(pairs) < expected_count:
        pairs.append(("", ""))
    return pairs[:expected_count]


async def generate_qa_pairs(
    chunk_texts: list[str],
    api_key: str | None,
    model: str | None = None,
    base_url: str | None = None,
    prompt_template: str | None = None,
    stats: dict[str, Any] | None = None,
) -> list[tuple[str, str]]:
    """为一批分块生成问答对；单批失败时该批返回空对，并把批次结果写入 stats。"""
    if not chunk_texts:
        return []
    if not api_key:
        logger.warning("QA extraction skipped: no API key")
        return [("", "")] * len(chunk_texts)

    failures = 0
    last_error = ""
    semaphore = asyncio.Semaphore(_QA_MAX_PARALLEL_BATCHES)

    async def _pairs_for_batch(batch_no: int, batch: list[str]) -> list[tuple[str, str]]:
        nonlocal failures, last_error
        prompt = (
            build_custom_qa_prompt(prompt_template, batch)
            if prompt_template
            else build_qa_prompt(batch)
        )
        async with semaphore:
            try:
                attempts = _QA_LLM_RETRIES + 1
                for attempt in range(attempts):
                    try:
                        return await asyncio.to_thread(
                            _request_pairs, prompt, api_key, model, base_url, len(batch)
                        )
                    except Exception as exc:
                        if attempt >= attempts - 1 or not is_retryable_exception(exc):
                            raise
                        delay = retry_delay_seconds(
                            exc, attempt, base_seconds=_QA_RETRY_BASE_SECONDS
                        )
                        logger.info(
                            "QA extraction: batch %d retry %d/%d after %.1fs: %s",
                            batch_no,
                            attempt + 1,
                            attempts - 1,
                            delay,
                            str(exc).splitlines()[0][:160],
                        )
                        await asyncio.sleep(delay)
                raise RuntimeError("QA retry loop exhausted")  # pragma: no cover
            except Exception as exc:
                failures += 1
                last_error = (str(exc).strip().splitlines() or [type(exc).__name__])[0][:200]
                logger.exception(
                    "QA extraction: batch %d failed (%d chunks) — keeping raw chunks",
                    batch_no,
                    len(batch),
                )
                return [("", "")] * len(batch)

    batches = [
        chunk_texts[start : start + _QA_BATCH_SIZE]
        for start in range(0, len(chunk_texts), _QA_BATCH_SIZE)
    ]
    results = await asyncio.gather(
        *(_pairs_for_batch(i + 1, batch) for i, batch in enumerate(batches))
    )
    if stats is not None:
        stats["total_batches"] = len(batches)
        stats["failed_batches"] = failures
        stats["last_error"] = last_error
    return [pair for batch_pairs in results for pair in batch_pairs]


def _request_pairs(
    prompt: str,
    api_key: str,
    model: str | None,
    base_url: str | None,
    expected_count: int,
) -> list[tuple[str, str]]:
    if not base_url or not base_url.strip():
        raise RuntimeError("LLM endpoint unavailable: base_url not configured")
    if not base_url or not base_url.strip():
        raise RuntimeError("LLM endpoint unavailable: base_url not configured")
    if not model or not model.strip():
        raise RuntimeError("LLM model not configured")
    provider_model = model
    url = base_url.rstrip("/") + "/chat/completions"
    body = {
        "model": provider_model,
        "messages": [{"role": "user", "content": prompt}],
        "temperature": 0.2,
        "max_tokens": 4096,
    }
    payload = json.dumps(body).encode("utf-8")
    headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}

    started = time.perf_counter()
    status = "error"
    try:
        response = safe_request(
            "POST", url, headers=headers, content=payload, timeout=_QA_LLM_TIMEOUT
        )
        result = json.loads(response.read().decode("utf-8"))
        response_text = result["choices"][0]["message"]["content"]
        status = "success"
        usage = result.get("usage") or {}
        if usage.get("prompt_tokens"):
            llm_tokens_total.labels(model=provider_model, type="prompt").inc(
                usage["prompt_tokens"]
            )
        if usage.get("completion_tokens"):
            llm_tokens_total.labels(model=provider_model, type="completion").inc(
                usage["completion_tokens"]
            )
        return parse_qa_response(response_text, expected_count)
    finally:
        llm_requests_total.labels(model=provider_model, status=status).inc()
        llm_request_duration_seconds.labels(model=provider_model).observe(
            time.perf_counter() - started
        )


def apply_qa_pairs(chunks: list[Any], pairs: list[tuple[str, str]]) -> int:
    """把问答对写回分块：``text`` 变成 Q/A 形式，原文留在 metadata。

    返回实际改写的分块数（0 表示全部降级为原文分块）。
    """
    applied = 0
    for chunk, (question, answer) in zip(chunks, pairs, strict=False):
        if not question or not answer:
            continue
        metadata = chunk.metadata or {}
        metadata.setdefault("original_text", chunk.text)
        metadata["qa_question"] = question
        metadata["qa_answer"] = answer
        chunk.metadata = metadata
        chunk.text = f"Q: {question}\nA: {answer}"
        applied += 1
    return applied
