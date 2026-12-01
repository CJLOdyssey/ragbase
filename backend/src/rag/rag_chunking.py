"""RAG pipeline 的语义分块。"""

import hashlib
import os
import re
from dataclasses import dataclass, field
from typing import Any

from core.infra.logging_config import get_logger

logger = get_logger(__name__)

# 单次索引允许的分块总数；超出部分不再建索引，避免超长文档拖垮索引链路
_CHUNK_MAX_CHUNKS = max(1, int(os.environ.get("CHUNK_MAX_CHUNKS", "2000")))


@dataclass
class Chunk:
    id: str
    text: str
    session_id: str
    run_id: str | None
    tags: list[str] = field(default_factory=list)
    embedding: list[float] | None = None
    metadata: dict[str, Any] = field(default_factory=dict)


def semantic_chunk(
    text: str,
    session_id: str,
    run_id: str | None = None,
    chunk_size: int = 512,
    overlap: int = 64,
    max_chunks: int | None = None,
) -> list[Chunk]:
    """将文本切分为重叠的词窗口，每个 markdown 章节生成一个 Chunk。

    ``chunk_size`` 统计的是*词数*（而非字符数）；相邻窗口按
    ``overlap`` 个词重叠，使跨越切分点的句子边界仍可检索。
    标题块（``#``/``##``/``###``）作为章节边界 —— 每个章节
    独立分块并继承该章节的标签。Chunk id 是内容哈希，因此
    对相同文本重新分块是幂等的。

    ``max_chunks`` 限制分块总数，超出部分不建索引并记录告警。
    """
    if not text or not text.strip():
        return []

    limit = _CHUNK_MAX_CHUNKS if max_chunks is None else max(1, max_chunks)
    sections = _split_sections(text)
    chunks: list[Chunk] = []
    for index, section in enumerate(sections):
        if len(chunks) >= limit:
            logger.warning(
                "chunking: 分块数达到上限 %d，丢弃剩余 %d 节（共 %d 节）",
                limit,
                len(sections) - index,
                len(sections),
            )
            break
        tags = _extract_tags(section)

        if len(section.split()) <= chunk_size:
            chunks.append(
                Chunk(
                    id=_hash_id(section),
                    text=section,
                    session_id=session_id,
                    run_id=run_id,
                    tags=tags,
                )
            )
        else:
            words = section.split()
            for chunk_text, start in _word_windows(words, chunk_size, overlap):
                chunks.append(
                    Chunk(
                        id=_hash_id(chunk_text + str(start)),
                        text=chunk_text,
                        session_id=session_id,
                        run_id=run_id,
                        tags=tags,
                    )
                )

    return chunks


def hierarchical_chunk(
    text: str,
    session_id: str,
    run_id: str | None = None,
    child_size: int = 256,
    child_overlap: int = 32,
    max_chunks: int | None = None,
) -> list[Chunk]:
    """层级分块：子块用于检索粒度，父块上下文存放在 metadata 中。

    每个 markdown 章节（按标题切分）是一个父块；子块是
    child_size 大小的重叠词窗口。完整父块文本随
    metadata["parent_text"]（连同 parent_id）一起保存，
    使检索返回子块的同时为 LLM 提供足够的上下文 ——
    子块保证精度，父块保证完整性。

    ``max_chunks`` 与语义分块共用同一上限与告警。
    """
    if not text or not text.strip():
        return []

    limit = _CHUNK_MAX_CHUNKS if max_chunks is None else max(1, max_chunks)
    sections = _split_sections(text)
    chunks: list[Chunk] = []
    for index, section in enumerate(sections):
        if len(chunks) >= limit:
            logger.warning(
                "chunking: 分块数达到上限 %d，丢弃剩余 %d 节（共 %d 节）",
                limit,
                len(sections) - index,
                len(sections),
            )
            break
        tags = _extract_tags(section)
        words = section.split()
        if not words:
            continue
        # 归一化后的父块：子块都是该字符串上的词窗口，
        # 因此每个子块都是父块的子串（匹配结果可复现）。
        parent_text = " ".join(words)
        parent_id = _hash_id(parent_text)

        if len(words) <= child_size:
            chunks.append(
                Chunk(
                    id=_hash_id(parent_text),
                    text=parent_text,
                    session_id=session_id,
                    run_id=run_id,
                    tags=tags,
                    metadata={"parent_id": parent_id, "parent_text": parent_text},
                )
            )
            continue

        for chunk_text, start in _word_windows(words, child_size, child_overlap):
            chunks.append(
                Chunk(
                    id=_hash_id(chunk_text + str(start)),
                    text=chunk_text,
                    session_id=session_id,
                    run_id=run_id,
                    tags=tags,
                    metadata={"parent_id": parent_id, "parent_text": parent_text},
                )
            )

    return chunks


TAG_PATTERNS: tuple[str, ...] = (
    r"##\s*(.+)",
    r"###\s*(.+)",
    r"```(\w+)",
    r"(Bug|Fix|Bugfix|修复|缺陷|BUG)",
    r"(PRD|Feature|需求|功能|设计)",
    r"(API|接口|端点|endpoint)",
    r"(Test|测试|test)",
    r"(Deploy|部署|CI/CD)",
)


def _split_sections(text: str) -> list[str]:
    """按标题边界将 Markdown 切分为非空分节。

    ``#``/``##``/``###`` 标题块开启一个新分节；其余文本各自成节。
    由语义分块与层次分块共用，确保二者遵守相同的边界规则。
    """
    return [
        s.strip()
        for s in re.split(r"(?=^#{1,3}\s)", text, flags=re.MULTILINE)
        if s.strip()
    ]


def _word_windows(words: list[str], size: int, overlap: int) -> list[tuple[str, int]]:
    """在一个分节上滑动词窗口，每个窗口附带其起始偏移量。

    尾部窗口在循环退出前产出，因此恰好落在 ``len(words)`` 上的窗口既不会
    死循环，也不会丢失尾部。
    退化尺寸会被钳制而非信任：``size <= 0`` 不产出任何窗口；``overlap >= size``
    会卡住 ``start`` 导致挂起——将其上限设为 ``size - 1``。
    """
    if size <= 0:
        return []
    overlap = max(0, min(overlap, size - 1))
    windows: list[tuple[str, int]] = []
    start = 0
    while start < len(words):
        end = min(start + size, len(words))
        windows.append((" ".join(words[start:end]), start))
        if end == len(words):
            break
        start = end - overlap
    return windows


def _extract_tags(text: str) -> list[str]:
    tags = []
    for pattern in TAG_PATTERNS:
        matches = re.findall(pattern, text, re.IGNORECASE)
        for m in matches:
            tag = m.strip().lower()[:32]
            if tag and tag not in tags:
                tags.append(tag)
    return tags


def _hash_id(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()[:16]
