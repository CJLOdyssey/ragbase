"""解析参数按请求覆盖：只作用于本次索引，不写知识库默认值。"""

from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest
from rag.rag_index_config import (
    IndexPlan,
    apply_plan_overrides,
    resolve_index_plan,
)

pytestmark = pytest.mark.unit

BASE = {
    "chunk_size": 512,
    "overlap": 64,
    "chunk_condition": "length",
    "chunk_length_threshold": 1000,
    "processing_mode": "chunk",
    "pdf_enhanced_parsing": False,
}


class TestApplyPlanOverrides:
    def test_empty_overrides_keep_plan(self):
        plan = resolve_index_plan(BASE)
        assert apply_plan_overrides(plan, None) == plan
        assert apply_plan_overrides(plan, {}) == plan

    def test_non_dict_overrides_ignored(self):
        plan = resolve_index_plan(BASE)
        assert apply_plan_overrides(plan, ["chunk_size", 300]) == plan  # type: ignore[arg-type]

    def test_chunk_size_and_overlap_applied_and_clamped(self):
        plan = resolve_index_plan(BASE)
        out = apply_plan_overrides(plan, {"chunk_size": 300, "overlap": 999})
        assert out.chunk_size == 300
        # 重叠不得超过「分块大小 - 1」
        assert out.overlap == 299

    def test_overlap_follows_overridden_size(self):
        plan = resolve_index_plan(BASE)
        out = apply_plan_overrides(plan, {"chunk_size": 100, "overlap": 64})
        assert (out.chunk_size, out.overlap) == (100, 64)

    def test_invalid_typed_values_are_ignored(self):
        plan = resolve_index_plan(BASE)
        out = apply_plan_overrides(
            plan,
            {
                "chunk_size": True,
                "overlap": "64",
                "chunk_condition": "unknown",
                "chunk_length_threshold": None,
                "processing_mode": "semantic",
                "pdf_enhanced_parsing": 1,
            },
        )
        assert out == plan

    def test_condition_mode_and_pdf_flag(self):
        plan = resolve_index_plan(BASE)
        out = apply_plan_overrides(
            plan,
            {
                "chunk_condition": "force",
                "chunk_length_threshold": 200,
                "processing_mode": "qa",
                "pdf_enhanced_parsing": True,
            },
        )
        assert out.chunk_condition == "force"
        assert out.chunk_length_threshold == 200
        assert out.processing_mode == "qa"
        assert out.pdf_enhanced_parsing is True

    def test_unknown_keys_do_not_leak_into_plan(self):
        plan = resolve_index_plan(BASE)
        out = apply_plan_overrides(plan, {"title_index": True, "image_index": True})
        assert out == plan, "索引增强不属于本次覆盖范围"
        assert isinstance(out, IndexPlan)


def _fake_item() -> SimpleNamespace:
    return SimpleNamespace(
        id="a1",
        user_id="admin-login",
        name="doc.pdf",
        knowledge_item_type="document",
        knowledge_base_id="kb-1",
        storage_path="/tmp/doc.pdf",
        source="upload",
        tags=[],
        indexed=False,
        index_error=None,
        updated_at=None,
        usage_count=0,
        size_bytes=100,
    )


class TestIndexEndpointForwardsOverrides:
    def test_body_params_forwarded_to_task(self, client):
        from routers.knowledge_items import ParsePreviewIn, _plan_overrides

        body = ParsePreviewIn(
            chunkSize=300,
            overlap=32,
            processingMode="qa",
            pdfEnhancedParsing=True,
        )
        assert _plan_overrides(body) == {
            "chunk_size": 300,
            "overlap": 32,
            "processing_mode": "qa",
            "pdf_enhanced_parsing": True,
        }

        task = MagicMock()
        with (
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                return_value=_fake_item(),
            ),
            patch("tasks.registry.index_knowledge_item", task),
        ):
            resp = client.post(
                "/api/knowledge-items/a1/index",
                json={"chunkSize": 300, "processingMode": "qa"},
            )

        assert resp.status_code == 200
        task.delay.assert_called_once_with("a1", "admin-login", {"chunk_size": 300, "processing_mode": "qa"})

    def test_no_body_forwards_empty_overrides(self, client):
        task = MagicMock()
        with (
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                return_value=_fake_item(),
            ),
            patch("tasks.registry.index_knowledge_item", task),
        ):
            resp = client.post("/api/knowledge-items/a1/index")

        assert resp.status_code == 200
        task.delay.assert_called_once_with("a1", "admin-login", {})

    def test_preview_uses_same_override_helper(self):
        from routers.knowledge_items import ParsePreviewIn, _plan_overrides

        # 预览与入库共用同一份覆盖逻辑：字段集合必须一致。
        body = ParsePreviewIn(
            chunkSize=128,
            overlap=16,
            chunkCondition="force",
            chunkLengthThreshold=5000,
            processingMode="chunk",
            pdfEnhancedParsing=False,
        )
        assert set(_plan_overrides(body)) == {
            "chunk_size",
            "overlap",
            "chunk_condition",
            "chunk_length_threshold",
            "processing_mode",
            "pdf_enhanced_parsing",
        }
