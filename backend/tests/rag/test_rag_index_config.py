"""解析参数 → 分块计划（rag/rag_index_config.py）单元测试。

这一层是「预览」与「入库」的共同事实源，因此重点验证：
默认值、非法值回落、三种分块条件的判定、不分块时的整篇单块语义。
"""

import pytest
from rag.rag_index_config import (
    DEFAULT_CHUNK_LENGTH_THRESHOLD,
    DEFAULT_CHUNK_SIZE,
    DEFAULT_OVERLAP,
    IndexPlan,
    build_chunks,
    chunk_unit_for,
    needs_chunking,
    resolve_index_plan,
)

pytestmark = pytest.mark.unit


class TestResolveIndexPlan:
    def test_defaults_for_none(self):
        plan = resolve_index_plan(None)
        assert plan.chunk_size == DEFAULT_CHUNK_SIZE
        assert plan.overlap == DEFAULT_OVERLAP
        assert plan.chunk_condition == "length"
        assert plan.chunk_length_threshold == DEFAULT_CHUNK_LENGTH_THRESHOLD
        assert plan.processing_mode == "chunk"
        assert plan.pdf_enhanced_parsing is False

    def test_non_dict_falls_back_to_defaults(self):
        """旧数据/测试替身可能是 MagicMock，绝不能因此抛错。"""
        plan = resolve_index_plan(object())  # type: ignore[arg-type]
        assert plan.chunk_size == DEFAULT_CHUNK_SIZE

    def test_reads_new_fields(self):
        plan = resolve_index_plan(
            {
                "pdf_enhanced_parsing": True,
                "processing_mode": "qa",
                "chunk_condition": "force",
                "chunk_length_threshold": 2048,
            }
        )
        assert plan.pdf_enhanced_parsing is True
        assert plan.processing_mode == "qa"
        assert plan.chunk_condition == "force"
        assert plan.chunk_length_threshold == 2048

    def test_invalid_enum_falls_back(self):
        plan = resolve_index_plan(
            {"processing_mode": "weird", "chunk_condition": "nope"}
        )
        assert plan.processing_mode == "chunk"
        assert plan.chunk_condition == "length"

    def test_overlap_clamped_below_chunk_size(self):
        plan = resolve_index_plan({"chunk_size": 100, "overlap": 500})
        assert plan.chunk_size == 100
        assert plan.overlap == 99

    def test_out_of_range_chunk_size_clamped(self):
        assert resolve_index_plan({"chunk_size": 5}).chunk_size == 50
        assert resolve_index_plan({"chunk_size": 99_999}).chunk_size == 2000

    def test_bool_is_not_int(self):
        """bool 是 int 的子类，不能把 True 当成 chunk_size。"""
        assert resolve_index_plan({"chunk_size": True}).chunk_size == DEFAULT_CHUNK_SIZE


class TestConditionThreshold:
    def test_length_uses_field(self):
        plan = resolve_index_plan({"chunk_length_threshold": 500})
        assert plan.condition_threshold == 500

    def test_force_threshold_zero(self):
        plan = resolve_index_plan({"chunk_condition": "force"})
        assert plan.condition_threshold == 0

    def test_model_pct_uses_ratio(self):
        plan = resolve_index_plan({"chunk_condition": "model_pct"})
        assert plan.condition_threshold > 1000


class TestNeedsChunking:
    def _plan(self, **kwargs) -> IndexPlan:
        return resolve_index_plan(kwargs)

    def test_short_text_not_chunked_under_length_rule(self):
        assert needs_chunking("短文本", self._plan(chunk_length_threshold=1000)) is False

    def test_long_text_chunked_under_length_rule(self):
        assert needs_chunking("x" * 1001, self._plan(chunk_length_threshold=1000)) is True

    def test_force_always_chunks(self):
        assert needs_chunking("短", self._plan(chunk_condition="force")) is True


class TestBuildChunks:
    def test_empty_text_returns_no_chunks(self):
        assert build_chunks("   ", resolve_index_plan(None), "s") == []

    def test_unsplit_returns_single_chunk(self):
        text = "## 标题\n短内容"
        chunks = build_chunks(
            text,
            resolve_index_plan({"chunk_length_threshold": 10_000}),
            "knowledge_item:x",
        )
        assert len(chunks) == 1
        assert chunks[0].text == text
        assert chunks[0].metadata["unsplit"] is True
        assert chunks[0].session_id == "knowledge_item:x"

    def test_force_chunking_splits_long_text(self):
        text = "\n\n".join(f"段落 {i} " + "内容" * 300 for i in range(6))
        chunks = build_chunks(
            text,
            resolve_index_plan({"chunk_condition": "force", "chunk_size": 100}),
            "knowledge_item:x",
        )
        assert len(chunks) > 1
        assert all(c.text.strip() for c in chunks)

    def test_chunk_ids_are_stable(self):
        text = "内容" * 2000
        plan = resolve_index_plan({"chunk_condition": "force", "chunk_size": 100})
        first = [c.id for c in build_chunks(text, plan, "s")]
        second = [c.id for c in build_chunks(text, plan, "s")]
        assert first == second


    def test_chunk_ids_are_namespaced_by_knowledge_item(self):
        """同内容不同知识条目不得复用分块 id，否则入库会跨条目覆盖。"""
        text = "内容" * 2000
        plan = resolve_index_plan({"chunk_condition": "force", "chunk_size": 100})
        first = build_chunks(text, plan, "knowledge_item:a")
        second = build_chunks(text, plan, "knowledge_item:b")
        assert [c.text for c in first] == [c.text for c in second]
        assert not ({c.id for c in first} & {c.id for c in second})


class TestChunkUnitFor:
    def test_chinese_uses_char(self):
        assert chunk_unit_for("数据仓库与数据挖掘课程设计说明文档") == "char"

    def test_english_uses_word(self):
        assert chunk_unit_for("The quick brown fox jumps over the lazy dog") == "word"

    def test_empty_defaults_to_word(self):
        assert chunk_unit_for("") == "word"


def test_custom_paragraph_mode_splits_by_markdown_headings() -> None:
    from rag.rag_index_config import apply_plan_overrides, build_chunks, resolve_index_plan

    plan = apply_plan_overrides(
        resolve_index_plan({}),
        {
            "chunk_condition": "force",
            "param_mode": "custom",
            "chunk_mode": "paragraph",
            "max_paragraph_depth": 2,
            "max_chunk_size": 8000,
        },
    )
    text = "# 一级标题\n\n正文一" + "甲" * 50 + "\n\n## 二级标题\n\n正文二"
    chunks = build_chunks(text, plan, "sess-1")
    assert len(chunks) == 2
    assert "一级标题" in chunks[0].text and "二级标题" in chunks[1].text


def test_custom_delimiter_mode_and_index_size_split() -> None:
    from rag.rag_index_config import apply_plan_overrides, build_chunks, resolve_index_plan

    plan = apply_plan_overrides(
        resolve_index_plan({}),
        {
            "chunk_condition": "force",
            "param_mode": "custom",
            "chunk_mode": "delimiter",
            "delimiter_preset": "custom",
            "delimiter_custom": "===|…",
            "index_size": 64,
        },
    )
    text = "=" * 0 + "段落一" + "字" * 80 + "===段落二===段落三"
    chunks = build_chunks(text, plan, "sess-2")
    assert len(chunks) >= 3
    assert all(len(chunk.text) <= 64 for chunk in chunks)


def test_custom_length_mode_uses_max_chunk_size() -> None:
    from rag.rag_index_config import apply_plan_overrides, build_chunks, resolve_index_plan

    plan = apply_plan_overrides(
        resolve_index_plan({}),
        {
            "chunk_condition": "force",
            "param_mode": "custom",
            "chunk_mode": "length",
            "max_chunk_size": 1000,
        },
    )
    chunks = build_chunks("文" * 2500, plan, "sess-3")
    assert len(chunks) >= 3
