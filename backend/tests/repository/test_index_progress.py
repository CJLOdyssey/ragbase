"""索引进度 repository 测试——通过 broker.get_redis mock Redis。"""

from unittest.mock import AsyncMock, patch

import pytest

pytestmark = pytest.mark.unit

from repository.index_progress import (
    get_index_progress,
    get_index_progress_batch,
    set_index_progress,
)


@pytest.fixture
def mock_redis():
    """可控的 Redis 桩：set/get 落到内存 dict，并记录写入参数。"""
    store: dict[str, str] = {}
    writes: list[tuple[str, str, dict]] = []

    async def _fake_set(key: str, value: str, **kwargs: object) -> bool:
        writes.append((key, value, kwargs))
        store[key] = value
        return True

    async def _fake_get(key: str) -> str | None:
        return store.get(key)

    async def _fake_mget(keys: list[str]) -> list[str | None]:
        return [store.get(key) for key in keys]

    redis = AsyncMock()
    redis.set.side_effect = _fake_set
    redis.get.side_effect = _fake_get
    redis.mget.side_effect = _fake_mget
    with patch("repository.index_progress.get_redis", return_value=redis):
        yield store, writes


class TestIndexProgress:
    async def test_set_and_get_progress(self, mock_redis):
        """应能设置并读取索引进度。"""
        knowledge_item_id = "test_knowledge_item_123"

        await set_index_progress(
            knowledge_item_id=knowledge_item_id,
            stage="chunking",
            percentage=50,
            message="Processing chunks...",
        )

        progress = await get_index_progress(knowledge_item_id)
        assert progress is not None
        assert progress["stage"] == "chunking"
        assert progress["percentage"] == 50
        assert progress["message"] == "Processing chunks..."

    async def test_get_nonexistent_progress(self, mock_redis):
        """知识条目不存在时应返回 None。"""
        progress = await get_index_progress("nonexistent_knowledge_item")
        assert progress is None

    async def test_update_progress(self, mock_redis):
        """应能更新同一知识条目的进度。"""
        knowledge_item_id = "test_knowledge_item_456"

        await set_index_progress(knowledge_item_id, "parsing", 10, "Starting...")
        await set_index_progress(knowledge_item_id, "chunking", 50, "Chunking...")
        await set_index_progress(knowledge_item_id, "embedding", 80, "Embedding...")

        progress = await get_index_progress(knowledge_item_id)
        assert progress is not None
        assert progress["stage"] == "embedding"
        assert progress["percentage"] == 80

    async def test_progress_stages(self, mock_redis):
        """应能处理所有进度阶段。"""
        knowledge_item_id = "test_knowledge_item_stages"
        stages = ["parsing", "chunking", "embedding", "storing", "done"]

        for i, stage in enumerate(stages):
            percentage = (i + 1) * 20
            await set_index_progress(knowledge_item_id, stage, percentage, f"Stage: {stage}")

            progress = await get_index_progress(knowledge_item_id)
            assert progress is not None
            assert progress["stage"] == stage
            assert progress["percentage"] == percentage

    async def test_ttl_set_on_write(self, mock_redis):
        """写入必须带 TTL（10 分钟），否则进度键永不回收。"""
        from repository.index_progress import PROGRESS_TTL_SECONDS

        _store, writes = mock_redis
        knowledge_item_id = "test_knowledge_item_ttl"
        await set_index_progress(knowledge_item_id, "done", 100, "Done")
        assert writes[0][2]["ex"] == PROGRESS_TTL_SECONDS

    async def test_redis_failure_degrades_gracefully(self):
        """Redis 故障时 set/get 静默降级（不抛异常）。"""
        with patch("repository.index_progress.get_redis", side_effect=ConnectionError("down")):
            await set_index_progress("a1", "parsing", 10, "x")
            assert await get_index_progress("a1") is None

    async def test_batch_reads_all_progress(self, mock_redis):
        """批量读取一次返回多个知识条目进度，缺失项不出现在映射里。"""
        store, _writes = mock_redis
        await set_index_progress("a1", "chunking", 50, "处理中")
        await set_index_progress("a2", "embedding", 80, "嵌入中")

        result = await get_index_progress_batch(["a1", "a2", "a3"])

        assert set(result) == {"a1", "a2"}
        assert result["a1"]["stage"] == "chunking"
        assert result["a2"]["percentage"] == 80
        assert "index_progress:a1" in store

    async def test_batch_empty_ids_skips_redis(self, mock_redis):
        """空编号列表直接返回空映射，不访问 Redis。"""
        from repository.index_progress import get_redis

        redis = get_redis()
        redis.mget.reset_mock()

        assert await get_index_progress_batch([]) == {}
        redis.mget.assert_not_called()
