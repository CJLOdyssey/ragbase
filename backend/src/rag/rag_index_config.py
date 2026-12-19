"""解析参数（parser_config）→ 分块计划的单一实现。

索引任务（``tasks/index_knowledge_item.py``）与数据预览接口
（``POST /api/knowledge-items/{id}/parse-preview``）共用本模块，
保证「预览看到的分块」与「真正入库的分块」一致 —— 两处各写一份
分块逻辑时，预览就会慢慢变成谎话。
"""

from __future__ import annotations

import dataclasses
import hashlib
import os
import re
from dataclasses import dataclass
from typing import Any

from core.infra.logging_config import get_logger

logger = get_logger(__name__)

DEFAULT_CHUNK_SIZE = 512
DEFAULT_OVERLAP = 64
# 分块条件阈值的默认值：原文长度大于 1000 才分块（对齐参考实现的默认值）。
DEFAULT_CHUNK_LENGTH_THRESHOLD = 1000
# 自定义分块模式下的默认值（对齐上传流程原型的默认参数）。
DEFAULT_MAX_CHUNK_SIZE = 8000
DEFAULT_MAX_PARAGRAPH_DEPTH = 5
DEFAULT_INDEX_SIZE = 512

# 「模型上下文 70%」条件的近似口径：按 8K token 窗口、1 token ≈ 3 字符估算。
# 精确值需要嵌入模型的真实窗口大小，当前未在模型元数据中暴露，
# 因此用保守常量近似，并允许通过环境变量校准。
MODEL_CONTEXT_CHARS = max(
    1000, int(os.environ.get("CHUNK_MODEL_CONTEXT_CHARS", "24000"))
)
MODEL_CONTEXT_RATIO = 0.7

CHUNK_CONDITIONS = ("length", "model_pct", "force")
PROCESSING_MODES = ("chunk", "qa")
PARAM_MODES = ("default", "custom")
CHUNK_MODES = ("paragraph", "length", "delimiter")
PARAGRAPH_DETECT_MODES = ("auto", "off", "force")
DELIMITER_PRESET_CHARS: dict[str, str] = {
    "br1": "\n",
    "br2": "\n\n",
    "period": "。",
    "excl": "！",
    "quest": "？",
    "semi": "；",
    "ellipsis": "……",
}
DELIMITER_PRESETS = ("none", *DELIMITER_PRESET_CHARS, "custom")
_HEADING_RE = re.compile(r"^(#{1,6})\s+\S")
_BLANK_LINE_RE = re.compile(r"\n\s*\n")


@dataclass(frozen=True)
class IndexPlan:
    """一次索引/预览实际采用的解析参数。"""

    chunk_size: int
    overlap: int
    chunk_condition: str
    chunk_length_threshold: int
    pdf_enhanced_parsing: bool
    processing_mode: str
    contextual_retrieval: bool
    title_index: bool
    image_index: bool
    auto_supp_index: bool
    # ===== 自定义分块（param_mode = custom） =====
    param_mode: str = "default"
    chunk_mode: str = "paragraph"
    paragraph_detect: str = "off"
    max_paragraph_depth: int = DEFAULT_MAX_PARAGRAPH_DEPTH
    max_chunk_size: int = DEFAULT_MAX_CHUNK_SIZE
    delimiter_preset: str = "none"
    delimiter_custom: str = ""
    index_size: int = DEFAULT_INDEX_SIZE
    qa_prompt: str = ""

    @property
    def condition_threshold(self) -> int:
        """当前分块条件对应的触发阈值（字符数）。"""
        if self.chunk_condition == "force":
            return 0
        if self.chunk_condition == "model_pct":
            return int(MODEL_CONTEXT_CHARS * MODEL_CONTEXT_RATIO)
        return self.chunk_length_threshold


def _clamp_int(value: Any, low: int, high: int, default: int) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        return default
    return max(low, min(high, value))


def _flag(config: dict[str, Any], key: str) -> bool:
    return bool(config.get(key))


def _enum(value: Any, allowed: tuple[str, ...], default: str) -> str:
    return value if isinstance(value, str) and value in allowed else default


def _plan_fields_from(config: dict[str, Any], base: IndexPlan | None = None) -> dict[str, Any]:
    """从 JSON 配置里读出扩展字段；缺键时沿用 base（覆盖场景）或默认值。"""

    def pick(key: str, default: Any) -> Any:
        if key in config:
            return config[key]
        return getattr(base, key) if base is not None else default

    return {
        "param_mode": _enum(pick("param_mode", None), PARAM_MODES, "default"),
        "chunk_mode": _enum(pick("chunk_mode", None), CHUNK_MODES, "paragraph"),
        "paragraph_detect": _enum(
            pick("paragraph_detect", None), PARAGRAPH_DETECT_MODES, "off"
        ),
        "max_paragraph_depth": _clamp_int(
            pick("max_paragraph_depth", None),
            1,
            9,
            base.max_paragraph_depth if base else DEFAULT_MAX_PARAGRAPH_DEPTH,
        ),
        "max_chunk_size": _clamp_int(
            pick("max_chunk_size", None),
            1000,
            1_000_000,
            base.max_chunk_size if base else DEFAULT_MAX_CHUNK_SIZE,
        ),
        "delimiter_preset": _enum(
            pick("delimiter_preset", None), DELIMITER_PRESETS, "none"
        ),
        "delimiter_custom": str(pick("delimiter_custom", "") or "")[:200],
        "index_size": _clamp_int(
            pick("index_size", None),
            64,
            616_000,
            base.index_size if base else DEFAULT_INDEX_SIZE,
        ),
        "qa_prompt": str(pick("qa_prompt", "") or ""),
    }


def resolve_index_plan(parser_config: dict[str, Any] | None) -> IndexPlan:
    """把知识库的 ``parser_config``（JSON 列，任意 dict）解析为强类型计划。

    非 dict（旧版本/未配置/测试替身）一律按默认值处理，绝不抛错 ——
    解析参数异常不应让索引整体失败。
    """
    config: dict[str, Any] = parser_config if isinstance(parser_config, dict) else {}

    chunk_size = _clamp_int(config.get("chunk_size"), 50, 2000, DEFAULT_CHUNK_SIZE)
    raw_overlap = _clamp_int(config.get("overlap"), 0, 500, DEFAULT_OVERLAP)
    overlap = min(raw_overlap, max(0, chunk_size - 1))

    condition = config.get("chunk_condition")
    if condition not in CHUNK_CONDITIONS:
        condition = "length"
    mode = config.get("processing_mode")
    if mode not in PROCESSING_MODES:
        mode = "chunk"

    return IndexPlan(
        chunk_size=chunk_size,
        overlap=overlap,
        chunk_condition=condition,
        chunk_length_threshold=_clamp_int(
            config.get("chunk_length_threshold"),
            1,
            100_000,
            DEFAULT_CHUNK_LENGTH_THRESHOLD,
        ),
        pdf_enhanced_parsing=_flag(config, "pdf_enhanced_parsing"),
        processing_mode=mode,
        contextual_retrieval=_flag(config, "contextual_retrieval"),
        title_index=_flag(config, "title_index"),
        image_index=_flag(config, "image_index"),
        auto_supp_index=_flag(config, "auto_supp_index"),
        **_plan_fields_from(config),
    )


def apply_plan_overrides(plan: IndexPlan, overrides: dict[str, Any] | None) -> IndexPlan:
    """按单次请求携带的解析参数覆盖知识库默认值 —— 只影响本次，不写库。

    导入向导在预览与入库两个动作上都会带上同一组参数：预览看到的分块
    与最终入库的分块必须一致，因此两处共用本函数。``None`` 表示沿用
    知识库默认值；非法字段一律忽略，不因参数异常让索引失败。
    """
    if not isinstance(overrides, dict) or not overrides:
        return plan

    values: dict[str, Any] = {}

    chunk_size = overrides.get("chunk_size")
    if isinstance(chunk_size, int) and not isinstance(chunk_size, bool):
        values["chunk_size"] = _clamp_int(chunk_size, 50, 2000, plan.chunk_size)

    target_size = values.get("chunk_size", plan.chunk_size)
    overlap = overrides.get("overlap")
    if isinstance(overlap, int) and not isinstance(overlap, bool):
        values["overlap"] = min(_clamp_int(overlap, 0, 500, plan.overlap), max(0, target_size - 1))

    condition = overrides.get("chunk_condition")
    if condition in CHUNK_CONDITIONS:
        values["chunk_condition"] = condition

    threshold = overrides.get("chunk_length_threshold")
    if isinstance(threshold, int) and not isinstance(threshold, bool):
        values["chunk_length_threshold"] = _clamp_int(threshold, 1, 100_000, plan.chunk_length_threshold)

    mode = overrides.get("processing_mode")
    if mode in PROCESSING_MODES:
        values["processing_mode"] = mode

    pdf_enhanced = overrides.get("pdf_enhanced_parsing")
    if isinstance(pdf_enhanced, bool):
        values["pdf_enhanced_parsing"] = pdf_enhanced

    for flag in ("title_index", "auto_supp_index", "image_index"):
        value = overrides.get(flag)
        if isinstance(value, bool):
            values[flag] = value

    # 扩展字段：仅当请求里显式携带时参与覆盖。
    ext_keys = (
        "param_mode",
        "chunk_mode",
        "paragraph_detect",
        "max_paragraph_depth",
        "max_chunk_size",
        "delimiter_preset",
        "delimiter_custom",
        "index_size",
        "qa_prompt",
    )
    ext_input = {key: overrides[key] for key in ext_keys if key in overrides and overrides[key] is not None}
    if ext_input:
        values.update(_plan_fields_from(ext_input, base=plan))

    return dataclasses.replace(plan, **values) if values else plan


def chunk_unit_for(text: str) -> str:
    """按文本的语言特征选择分块口径：中文主导用 char，否则用 word。

    中文没有空格分词，若仍用 word 口径，整篇文档会被切成极少几个巨型
    块，检索粒度严重退化。以 CJK 字符占比判断，超过约 1/4 即视为中文主导。
    """
    if not text:
        return "word"
    sample = text[:20000]
    if not sample.strip():
        return "word"
    cjk = sum(1 for ch in sample if "\u4e00" <= ch <= "\u9fff")
    return "char" if cjk / len(sample) >= 0.25 else "word"


def needs_chunking(text: str, plan: IndexPlan) -> bool:
    """按「分块条件」判断该文档是否需要分块。

    - ``force``：强制分块；
    - ``model_pct``：原文超过模型上下文 70% 才分块；
    - ``length``：原文长度大于阈值才分块。
    """
    if plan.chunk_condition == "force":
        return True
    return len(text) > plan.condition_threshold


# ===== 自定义分块策略 =====


def _markdown_sections(text: str, max_depth: int) -> list[str]:
    """按 Markdown 标题切段：只认 1..max_depth 级标题，返回各段原文（含标题行）。"""
    sections: list[str] = []
    current: list[str] = []
    for line in text.split("\n"):
        match = _HEADING_RE.match(line)
        if match and len(match.group(1)) <= max_depth:
            if current:
                sections.append("\n".join(current).strip())
            current = [line]
        else:
            current.append(line)
    if current:
        sections.append("\n".join(current).strip())
    return [section for section in sections if section]


def _has_markdown_heading(text: str) -> bool:
    return any(_HEADING_RE.match(line) for line in text.split("\n"))


def _paragraph_pieces(text: str, plan: IndexPlan) -> list[str]:
    """按段落分块：优先 Markdown 标题切段；模型识别开启时退回空行分段。"""
    has_md = _has_markdown_heading(text)
    use_model = plan.paragraph_detect == "force" or (
        plan.paragraph_detect == "auto" and not has_md
    )
    if use_model:
        pieces = [part.strip() for part in _BLANK_LINE_RE.split(text)]
        return [piece for piece in pieces if piece]
    if has_md:
        return _markdown_sections(text, plan.max_paragraph_depth)
    return [text]


def _by_length(text: str, plan: IndexPlan, session_id: str) -> list[Any]:
    from rag.rag_chunking import semantic_chunk

    return semantic_chunk(
        text,
        session_id=session_id,
        run_id=None,
        chunk_size=plan.max_chunk_size,
        overlap=0,
        unit=chunk_unit_for(text),
    )


def _resolve_delimiters(plan: IndexPlan) -> list[str]:
    if plan.delimiter_preset == "custom":
        raw = plan.delimiter_custom.strip()
        if not raw:
            return []
        parts = [part.replace("\\n", "\n").replace("\\t", "\t") for part in raw.split("|")]
        return [part for part in parts if part]
    char = DELIMITER_PRESET_CHARS.get(plan.delimiter_preset)
    return [char] if char else []


def _delimiter_pieces(text: str, plan: IndexPlan) -> list[str]:
    delimiters = _resolve_delimiters(plan)
    if not delimiters:
        return [text]
    pattern = "|".join(re.escape(item) for item in delimiters)
    return [piece.strip() for piece in re.split(pattern, text) if piece.strip()]


def _split_by_index_size(pieces: list[str], size: int) -> list[str]:
    """索引大小：对超过上限的分块按字符硬切，保证向量化输入不超长。"""
    result: list[str] = []
    for piece in pieces:
        if len(piece) <= size:
            result.append(piece)
            continue
        result.extend(piece[start : start + size] for start in range(0, len(piece), size))
    return result


def _custom_chunks(text: str, plan: IndexPlan, session_id: str) -> list[Any]:
    from rag.rag_chunking import Chunk, semantic_chunk

    chunks: list[Any] = []
    if plan.chunk_mode == "length":
        return _by_length(text, plan, session_id)

    pieces = (
        _delimiter_pieces(text, plan)
        if plan.chunk_mode == "delimiter"
        else _paragraph_pieces(text, plan)
    )

    unit = chunk_unit_for(text)
    for piece in pieces:
        if len(piece) > plan.max_chunk_size:
            chunks.extend(
                semantic_chunk(
                    piece,
                    session_id=session_id,
                    run_id=None,
                    chunk_size=plan.max_chunk_size,
                    overlap=0,
                    unit=unit,
                )
            )
        else:
            chunks.append(
                Chunk(
                    id=_content_hash(piece),
                    text=piece,
                    session_id=session_id,
                    run_id=None,
                )
            )

    if plan.processing_mode == "chunk" and plan.index_size > 0:
        sized: list[Any] = []
        for chunk in chunks:
            for piece in _split_by_index_size([chunk.text], plan.index_size):
                sized.append(
                    Chunk(
                        id=_content_hash(piece),
                        text=piece,
                        session_id=session_id,
                        run_id=None,
                    )
                )
        chunks = sized
    return chunks


def build_chunks(
    text: str,
    plan: IndexPlan,
    session_id: str,
    stats: dict[str, Any] | None = None,
) -> list[Any]:
    """按计划把原文切成 ``Chunk`` 列表；不满足分块条件时整篇一个分块。

    ``stats`` 会记录分块是否触达上限而被截断（``truncated`` / ``max_chunks``），
    供索引与预览对用户显式报错，绝不让长文档悄悄丢尾部内容。
    """
    from rag.rag_chunking import (
        _CHUNK_MAX_CHUNKS,
        Chunk,
        semantic_chunk,
    )

    if not text or not text.strip():
        return []

    if not needs_chunking(text, plan):
        return [
            Chunk(
                id=_scoped_chunk_id(session_id, 0, _content_hash(text)),
                text=text,
                session_id=session_id,
                run_id=None,
                metadata={"unsplit": True},
            )
        ]

    if plan.param_mode == "custom":
        chunks = _custom_chunks(text, plan, session_id)
        if len(chunks) > _CHUNK_MAX_CHUNKS:
            logger.warning(
                "chunking: 自定义分块数 %d 超过上限 %d，已截断",
                len(chunks),
                _CHUNK_MAX_CHUNKS,
            )
            if stats is not None:
                stats["truncated"] = True
                stats["max_chunks"] = _CHUNK_MAX_CHUNKS
            chunks = chunks[:_CHUNK_MAX_CHUNKS]
    else:
        chunks = semantic_chunk(
            text,
            session_id=session_id,
            run_id=None,
            chunk_size=plan.chunk_size,
            overlap=plan.overlap,
            unit=chunk_unit_for(text),
            stats=stats,
        )
    # 分块主键必须全局唯一：session_id 包含知识条目 id，叠加顺序号后
    # 即使不同文件/同一文件的重复段落文本完全一致，也不会在向量表中互相覆盖。
    for index, chunk in enumerate(chunks):
        chunk.id = _scoped_chunk_id(session_id, index, chunk.id)
    return chunks


def _scoped_chunk_id(session_id: str, index: int, raw_id: str) -> str:
    return hashlib.sha256(f"{session_id}:{index}:{raw_id}".encode()).hexdigest()[:16]


def _content_hash(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()[:16]
