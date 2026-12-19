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


@pytest.mark.asyncio
async def test_index_lock_renew_and_token_guarded_release():
    """长任务续锁/续进度，且释放只删除自己 token 持有的锁。"""
    from repository.index_progress import (
        INDEX_LOCK_TTL_SECONDS,
        PROGRESS_TTL_SECONDS,
        acquire_index_lock,
        refresh_index_lock,
        release_index_lock,
        touch_index_progress,
    )

    store: dict[str, str] = {}

    async def _set(key, value, **kwargs):
        if kwargs.get("nx") and key in store:
            return False
        store[key] = value
        return True

    async def _get(key):
        return store.get(key)

    async def _expire(key, ttl):
        return key in store

    async def _delete(key):
        store.pop(key, None)
        return 1

    redis = AsyncMock()
    redis.set.side_effect = _set
    redis.get.side_effect = _get
    redis.expire.side_effect = _expire
    redis.delete.side_effect = _delete

    with patch("repository.index_progress.get_redis", return_value=redis):
        assert await acquire_index_lock("a1", token="tok-1") is True
        # 第二个任务抢不到锁，且不覆盖持有者 token。
        assert await acquire_index_lock("a1", token="tok-2") is False
        assert store["index_lock:a1"] == "tok-1"

        await set_index_progress("a1", "embedding", 50, "x")
        # 非持有者 token 不得替他人续期。
        assert await refresh_index_lock("a1", token="tok-2") is False
        assert await refresh_index_lock("a1", token="tok-1") is True
        assert await touch_index_progress("a1") is True
        redis.expire.assert_any_await("index_lock:a1", INDEX_LOCK_TTL_SECONDS)
        redis.expire.assert_any_await("index_progress:a1", PROGRESS_TTL_SECONDS)

        # 过期后锁可能已被新任务接管：旧任务释放不得误删。
        store["index_lock:a1"] = "tok-new"
        await release_index_lock("a1", token="tok-1")
        assert store["index_lock:a1"] == "tok-new"

        await release_index_lock("a1", token="tok-new")
        assert "index_lock:a1" not in store
        deletes = redis.delete.await_count
        await release_index_lock("a1", token="tok-new")
        assert redis.delete.await_count == deletes
