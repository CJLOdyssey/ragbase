"""知识库配置变更/改绑后的索引任务入队失败闭环测试。"""

from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

pytestmark = pytest.mark.unit


class TestKbIndexQueueClosure:
    async def test_config_change_enqueue_failure_persists_retryable_error(self):
        """broker 入队失败不能只记日志：失败条目必须落明确错误供巡检补偿。"""
        from routers.knowledge_bases import _apply_indexing_change

        task = MagicMock()
        task.delay.side_effect = [None, RuntimeError("broker down")]
        with (
            patch(
                "routers.knowledge_bases.change_indexing_config",
                new=AsyncMock(return_value=(MagicMock(), ["i1", "i2"])),
            ),
            patch("rag.rag_store.PgVectorStore") as store_cls,
            patch(
                "repository.knowledge_items.prepare_knowledge_item_index_retry",
                new=AsyncMock(),
            ) as mock_prepare,
            patch(
                "repository.knowledge_items.set_knowledge_item_index_result",
                new=AsyncMock(),
            ) as mock_set_result,
            patch("tasks.registry.index_knowledge_item", new=task),
        ):
            store_cls.return_value.clear_knowledge_items = AsyncMock()
            queued = await _apply_indexing_change(
                "kb-1", "u1", parser_config={"chunk_size": 256}
            )

        assert queued == 1
        assert [c.args[0] for c in mock_prepare.await_args_list] == ["i1", "i2"]
        mock_set_result.assert_awaited_once_with(
            "i2", False, "索引任务排队失败，请稍后重试"
        )

    async def test_reassign_enqueue_failure_marks_failed_after_prepare(self):
        """改绑后重新入队失败：先准备 queued，失败时写回明确失败原因。"""
        from routers.knowledge_bases import _invalidate_after_kb_change

        item = SimpleNamespace(
            indexed=True,
            index_error=None,
            knowledge_item_type="document",
        )
        task = MagicMock()
        task.delay.side_effect = RuntimeError("broker down")
        with (
            patch(
                "repository.knowledge_items.get_knowledge_item_for_user",
                new=AsyncMock(return_value=item),
            ),
            patch("rag.rag_store.PgVectorStore") as store_cls,
            patch(
                "repository.knowledge_items.prepare_knowledge_item_index_retry",
                new=AsyncMock(),
            ) as mock_prepare,
            patch(
                "repository.knowledge_items.set_knowledge_item_index_result",
                new=AsyncMock(),
            ) as mock_set_result,
            patch("tasks.registry.index_knowledge_item", new=task),
        ):
            store_cls.return_value.clear_knowledge_items = AsyncMock()
            await _invalidate_after_kb_change(["i1"], "kb-new", "u1")

        store_cls.return_value.clear_knowledge_items.assert_awaited_once_with(["i1"])
        mock_prepare.assert_awaited_once_with("i1")
        assert [c.args for c in mock_set_result.await_args_list] == [
            ("i1", False, None),
            ("i1", False, "索引任务排队失败，请稍后重试"),
        ]
