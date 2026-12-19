"""解析参数按请求覆盖：导入参数保存为条目快照，重建/重试沿用该快照。"""

from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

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
        out = apply_plan_overrides(plan, {"unknown_key": True, "chunk_mode": "bogus"})
        assert out == plan
        assert isinstance(out, IndexPlan)

    def test_index_boost_flags_and_custom_chunk_fields(self):
        plan = resolve_index_plan(BASE)
        out = apply_plan_overrides(
            plan,
            {
                "title_index": True,
                "image_index": True,
                "param_mode": "custom",
                "chunk_mode": "paragraph",
                "paragraph_detect": "auto",
                "max_paragraph_depth": 3,
                "max_chunk_size": 9000,
                "index_size": 1024,
                "qa_prompt": "Q/A",
            },
        )
        assert out.title_index is True
        assert out.image_index is True
        assert out.param_mode == "custom"
        assert out.max_paragraph_depth == 3
        assert out.max_chunk_size == 9000
        assert out.index_size == 1024
        assert out.qa_prompt == "Q/A"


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
        parse_config=None,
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

    def test_body_params_saved_as_item_snapshot(self, client):
        task = MagicMock()
        saver = AsyncMock()
        with (
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                return_value=_fake_item(),
            ),
            patch("tasks.registry.index_knowledge_item", task),
            patch("repository.knowledge_items.set_knowledge_item_parse_config", saver),
        ):
            resp = client.post(
                "/api/knowledge-items/a1/index",
                json={"chunkSize": 300, "overlap": 32},
            )

        assert resp.status_code == 200
        # 导入参数保存到条目上，重建索引/重试才有据可依
        saver.assert_called_once_with("a1", "admin-login", {"chunk_size": 300, "overlap": 32})

    def test_no_body_without_snapshot_uses_kb_defaults(self, client):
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
        task.delay.assert_called_once_with("a1", "admin-login")

    def test_no_body_reuses_stored_snapshot(self, client):
        item = _fake_item()
        item.parse_config = {"chunk_size": 256, "processing_mode": "qa"}
        task = MagicMock()
        with (
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                return_value=item,
            ),
            patch("tasks.registry.index_knowledge_item", task),
        ):
            resp = client.post("/api/knowledge-items/a1/index")

        assert resp.status_code == 200
        task.delay.assert_called_once_with(
            "a1", "admin-login", {"chunk_size": 256, "processing_mode": "qa"}
        )

    def test_retry_reuses_stored_snapshot(self, client):
        item = _fake_item()
        item.parse_config = {"chunk_size": 256}
        task = MagicMock()
        with (
            patch(
                "routers.knowledge_items.get_knowledge_item_for_user",
                return_value=item,
            ),
            patch("tasks.registry.index_knowledge_item", task),
            patch("repository.knowledge_items.set_knowledge_item_index_result"),
        ):
            resp = client.post("/api/knowledge-items/a1/retry-index")

        assert resp.status_code == 200
        task.delay.assert_called_once_with("a1", "admin-login", {"chunk_size": 256})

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


class TestParserConfigChanged:
    """本次用条目快照时，知识库默认参数被改动不应作废产物。"""

    def test_kb_default_change_invalidates_without_snapshot(self):
        from tasks.index_knowledge_item import _parser_config_changed

        assert _parser_config_changed({"chunk_size": 512}, {"chunk_size": 800}, None) is True
        assert _parser_config_changed({"chunk_size": 512}, {"chunk_size": 512}, {}) is False

    def test_kb_default_change_invalidates_snapshot(self):
        """知识库级配置变更后，即使任务携带先前条目快照也必须判定过期。"""
        from tasks.index_knowledge_item import _parser_config_changed

        assert (
            _parser_config_changed({"chunk_size": 512}, {"chunk_size": 800}, {"chunk_size": 300})
            is True
        )
