"""上下文检索（Contextual Retrieval）——Anthropic 提出的提升 RAG 准确率的技术。

在嵌入之前，为每个分块前置一段由 LLM 生成的简短文档级上下文摘要。Anthropic 的
研究表明这样可将检索失败率降低 67%（无关分块从 5.17% → 1.67%）。

上下文前缀与分块文本一同嵌入（获得更好的语义匹配），但原始文本会保留在 metadata 中，
用于展示和 LLM 上下文注入。
"""

from __future__ import annotations

import os
from typing import Any

from core.infra.logging_config import get_logger

logger = get_logger(__name__)

# Context prefix target length — short enough to not dilute the chunk signal,
# long enough to ground the embedding in document-level semantics.
_CONTEXT_MAX_WORDS = int(os.environ.get("CONTEXTUAL_MAX_WORDS", "80"))

# LLM budget for context generation — one call per batch of chunks.
_CONTEXT_LLM_TIMEOUT = int(os.environ.get("CONTEXTUAL_LLM_TIMEOUT", "30"))


def build_context_prefix_prompt(
    document_text: str,
    chunks: list[str],
) -> str:
    """构建用于为每个分块生成上下文前缀的 LLM 提示词。

    提示词要求给出简洁的文档级摘要（1-2 句），帮助在分块孤立出现时消除歧义——
    例如它属于哪个文件、哪个主题、文档的哪一节。
    """
    # Truncate document to fit LLM context window — first 2000 chars usually
    # contains the title, TOC, and key sections.
    truncated_doc = document_text[:2000]
    if len(document_text) > 2000:
        truncated_doc += "\n...[truncated]..."

    # Batch chunks to reduce LLM calls — ask for one context per chunk.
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
    # Strip markdown code fences if present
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
) -> list[str]:
    """为一批分块生成文档级上下文前缀。

    使用与 RAG 生成流水线相同的 LLM 提供方。
    每个分块返回一个前缀——失败时返回空字符串（优雅降级）。
    """
    if not chunk_texts:
        return []

    if not api_key:
        logger.warning("Contextual retrieval skipped: no API key")
        return [""] * len(chunk_texts)

    prompt = build_context_prefix_prompt(document_text, chunk_texts)

    try:
        import json
        import urllib.request

        # Use OpenAI-compatible chat completions API
        provider_model = model or "deepseek-ai/DeepSeek-V3"
        url = (base_url or "https://api.siliconflow.cn/v1") + "/chat/completions"

        body = {
            "model": provider_model,
            "messages": [{"role": "user", "content": prompt}],
            "temperature": 0.3,
            "max_tokens": 2000,
        }

        payload = json.dumps(body).encode("utf-8")
        req = urllib.request.Request(url, data=payload, method="POST")
        req.add_header("Authorization", f"Bearer {api_key}")
        req.add_header("Content-Type", "application/json")

        with urllib.request.urlopen(req, timeout=_CONTEXT_LLM_TIMEOUT) as resp:  # nosec B310
            result = json.loads(resp.read().decode("utf-8"))

        response_text = result["choices"][0]["message"]["content"]
        return parse_context_response(response_text, len(chunk_texts))

    except Exception:
        logger.exception("Contextual retrieval: LLM call failed — falling back to no context")
        return [""] * len(chunk_texts)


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
        # Preserve original text for display and LLM context
        chunk.metadata["original_text"] = chunk.text
        chunk.metadata["context_prefix"] = prefix
        # Prepend context for embedding — this is what the vector captures
        chunk.text = f"{prefix}\n\n{chunk.text}"
