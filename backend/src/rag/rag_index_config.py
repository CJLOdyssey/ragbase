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
from dataclasses import dataclass
from typing import Any

from core.infra.logging_config import get_logger

logger = get_logger(__name__)

DEFAULT_CHUNK_SIZE = 512
DEFAULT_OVERLAP = 64
# 分块条件阈值的默认值：原文长度大于 1000 才分块（对齐参考实现的默认值）。
DEFAULT_CHUNK_LENGTH_THRESHOLD = 1000

# 「模型上下文 70%」条件的近似口径：按 8K token 窗口、1 token ≈ 3 字符估算。
# 精确值需要嵌入模型的真实窗口大小，当前未在模型元数据中暴露，
# 因此用保守常量近似，并允许通过环境变量校准。
MODEL_CONTEXT_CHARS = max(
    1000, int(os.environ.get("CHUNK_MODEL_CONTEXT_CHARS", "24000"))
)
MODEL_CONTEXT_RATIO = 0.7

CHUNK_CONDITIONS = ("length", "model_pct", "force")
PROCESSING_MODES = ("chunk", "qa")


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


def build_chunks(
    text: str,
    plan: IndexPlan,
    session_id: str,
) -> list[Any]:
    """按计划把原文切成 ``Chunk`` 列表；不满足分块条件时整篇一个分块。"""
    from rag.rag_chunking import Chunk, semantic_chunk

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

    chunks = semantic_chunk(
        text,
        session_id=session_id,
        run_id=None,
        chunk_size=plan.chunk_size,
        overlap=plan.overlap,
        unit=chunk_unit_for(text),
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
