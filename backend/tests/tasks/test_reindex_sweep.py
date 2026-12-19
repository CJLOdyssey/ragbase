"""周期性重建索引扫描测试（backend/tasks/reindex_sweep.py）。"""

import os
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from tasks.reindex_sweep import _reindex_sweep


@pytest.fixture(autouse=True)
def _no_inflight():
    """默认让 in-flight 守卫保持离线（单元测试中没有 Redis）。"""
    with (
        patch("tasks.reindex_sweep.is_index_in_flight", new=AsyncMock(return_value=False)),
        patch(
            "repository.knowledge_items.prepare_knowledge_item_index_retry",
            new=AsyncMock(),
        ),
        patch(
            "repository.knowledge_items.set_knowledge_item_index_result",
            new=AsyncMock(),
        ),
    ):
        yield


def _knowledge_item(knowledge_item_id: str, user_id: str, path: str, indexed: bool, updated_at: datetime):
    a = MagicMock()
    a.id = knowledge_item_id
    a.user_id = user_id
    a.storage_path = path
    a.indexed = indexed
    # 真实扫描只处理已绑定知识库的知识条目。
    a.knowledge_base_id = "kb1"
    a.updated_at = updated_at
    a.created_at = updated_at
    a.index_retry_count = 0
    a.index_next_retry_at = None
    a.parse_config = None
    return a


class TestReindexSweep:
    @pytest.mark.asyncio
    async def test_skips_inflight_knowledge_item(self, tmp_path):
        """并发防重：索引任务在飞的知识条目不入队（手动触发与 sweep 竞争时）。"""
        f = tmp_path / "doc.md"
        f.write_text("v1", encoding="utf-8")
        knowledge_item = _knowledge_item("a1", "u1", str(f), indexed=False, updated_at=datetime.now(UTC))

        session = _session_with_knowledge_items([knowledge_item])
        with (
            patch("core.infra.database.get_session_factory", return_value=lambda: _SessionCtx(session)),
            patch("tasks.registry.index_knowledge_item") as task,
            patch("tasks.reindex_sweep.is_index_in_flight", new=AsyncMock(return_value=True)),
        ):
            result = await _reindex_sweep()

        assert result == {"queued": 0}
        task.delay.assert_not_called()

    @pytest.mark.asyncio
    async def test_reindexes_changed_file(self, tmp_path):
        """文件 mtime 晚于 updated_at → 入队。"""
        f = tmp_path / "doc.md"
        f.write_text("v1", encoding="utf-8")
        # 模拟外部替换：文件比数据库记录更新。
        future = datetime.now(UTC) + timedelta(minutes=5)
        os.utime(f, (future.timestamp(), future.timestamp()))
        knowledge_item = _knowledge_item("a1", "u1", str(f), indexed=True, updated_at=datetime.now(UTC))

        session = _session_with_knowledge_items([knowledge_item])
        with (
            patch("core.infra.database.get_session_factory", return_value=lambda: _SessionCtx(session)),
            patch("tasks.registry.index_knowledge_item") as task,
        ):
            result = await _reindex_sweep()

        assert result == {"queued": 1}
        task.delay.assert_called_once_with("a1", "u1")

    @pytest.mark.asyncio
    async def test_skips_unchanged_indexed(self, tmp_path):
        f = tmp_path / "doc.md"
        f.write_text("v1", encoding="utf-8")
        # 固定 mtime，避免文件系统时间精度使“刚写入”的文件被误判为更新。
        mtime = datetime.now(UTC) - timedelta(minutes=10)
        os.utime(f, (mtime.timestamp(), mtime.timestamp()))
        knowledge_item = _knowledge_item("a1", "u1", str(f), indexed=True, updated_at=mtime)

        session = _session_with_knowledge_items([knowledge_item])
        with (
            patch("core.infra.database.get_session_factory", return_value=lambda: _SessionCtx(session)),
            patch("tasks.registry.index_knowledge_item") as task,
        ):
            result = await _reindex_sweep()
        assert result == {"queued": 0}
        task.delay.assert_not_called()

    @pytest.mark.asyncio
    async def test_retries_unindexed(self, tmp_path):
        """首次索引失败（indexed=False）会被重试。"""
        f = tmp_path / "doc.md"
        f.write_text("v1", encoding="utf-8")
        knowledge_item = _knowledge_item("a1", "u1", str(f), indexed=False, updated_at=datetime.now(UTC))

        session = _session_with_knowledge_items([knowledge_item])
        with (
            patch("core.infra.database.get_session_factory", return_value=lambda: _SessionCtx(session)),
            patch("tasks.registry.index_knowledge_item") as task,
        ):
            result = await _reindex_sweep()
        assert result == {"queued": 1}
        task.delay.assert_called_once()

    @pytest.mark.asyncio
    async def test_skips_missing_file(self, tmp_path):
        knowledge_item = _knowledge_item("a1", "u1", str(tmp_path / "gone.md"), indexed=False, updated_at=datetime.now(UTC))
        session = _session_with_knowledge_items([knowledge_item])
        with (
            patch("core.infra.database.get_session_factory", return_value=lambda: _SessionCtx(session)),
            patch("tasks.registry.index_knowledge_item") as task,
        ):
            result = await _reindex_sweep()
        assert result == {"queued": 0}
        task.delay.assert_not_called()

    @pytest.mark.asyncio
    async def test_uses_created_at_when_updated_at_missing(self, tmp_path):
        """updated_at 为 None → 回退到 created_at 进行 mtime 比较。"""
        f = tmp_path / "doc.md"
        f.write_text("v1", encoding="utf-8")
        past = datetime.now(UTC) - timedelta(minutes=10)
        knowledge_item = _knowledge_item("a1", "u1", str(f), indexed=True, updated_at=None)
        knowledge_item.created_at = past

        session = _session_with_knowledge_items([knowledge_item])
        with (
            patch("core.infra.database.get_session_factory", return_value=lambda: _SessionCtx(session)),
            patch("tasks.registry.index_knowledge_item") as task,
        ):
            result = await _reindex_sweep()
        assert result == {"queued": 1}  # 文件时间（当前）晚于 created_at（10 分钟前）-> 触发重建索引
        task.delay.assert_called_once()

    def test_run_reindex_sweep_sync_wrapper(self, tmp_path):
        """同步入口委托给异步扫描。"""
        f = tmp_path / "doc.md"
        f.write_text("v1", encoding="utf-8")
        knowledge_item = _knowledge_item("a1", "u1", str(f), indexed=False, updated_at=datetime.now(UTC))

        session = _session_with_knowledge_items([knowledge_item])
        with (
            patch("core.infra.database.get_session_factory", return_value=lambda: _SessionCtx(session)),
            patch("tasks.registry.index_knowledge_item") as task,
        ):
            from tasks.reindex_sweep import run_reindex_sweep

            result = run_reindex_sweep()
        assert result == {"queued": 1}
        task.delay.assert_called_once()



def _session_with_knowledge_items(knowledge_items):
    """execute -> .all() 链条同步返回投影行的 Session。

    该扫描选取显式列，因此返回的是类 Row 对象；
    用 MagicMock 知识条目代替它们（仅支持属性访问）。
    """
    result_mock = MagicMock()
    result_mock.all.return_value = knowledge_items
    session = AsyncMock()
    session.execute.return_value = result_mock
    return session


class _SessionCtx:
    def __init__(self, session):
        self._session = session

    async def __aenter__(self):
        return self._session

    async def __aexit__(self, *args):
        pass


class TestReindexSweepBackoffAndSnapshot:
    @pytest.mark.asyncio
    async def test_skips_item_over_max_attempts(self, tmp_path):
        f = tmp_path / "doc.md"
        f.write_text("v1", encoding="utf-8")
        item = _knowledge_item("a1", "u1", str(f), indexed=False, updated_at=datetime.now(UTC))
        item.index_retry_count = 8
        session = _session_with_knowledge_items([item])
        with (
            patch("core.infra.database.get_session_factory", return_value=lambda: _SessionCtx(session)),
            patch("tasks.registry.index_knowledge_item") as task,
        ):
            result = await _reindex_sweep()
        assert result == {"queued": 0}
        task.delay.assert_not_called()

    @pytest.mark.asyncio
    async def test_skips_item_before_next_retry_time(self, tmp_path):
        f = tmp_path / "doc.md"
        f.write_text("v1", encoding="utf-8")
        item = _knowledge_item("a1", "u1", str(f), indexed=False, updated_at=datetime.now(UTC))
        item.index_retry_count = 1
        item.index_next_retry_at = datetime.now(UTC) + timedelta(minutes=5)
        session = _session_with_knowledge_items([item])
        with (
            patch("core.infra.database.get_session_factory", return_value=lambda: _SessionCtx(session)),
            patch("tasks.registry.index_knowledge_item") as task,
        ):
            result = await _reindex_sweep()
        assert result == {"queued": 0}
        task.delay.assert_not_called()

    @pytest.mark.asyncio
    async def test_forwards_parse_snapshot_when_retry_due(self, tmp_path):
        f = tmp_path / "doc.md"
        f.write_text("v1", encoding="utf-8")
        item = _knowledge_item("a1", "u1", str(f), indexed=False, updated_at=datetime.now(UTC))
        item.index_retry_count = 1
        item.index_next_retry_at = datetime.now(UTC) - timedelta(seconds=1)
        item.parse_config = {"chunk_size": 256, "overlap": 32}
        session = _session_with_knowledge_items([item])
        with (
            patch("core.infra.database.get_session_factory", return_value=lambda: _SessionCtx(session)),
            patch("tasks.registry.index_knowledge_item") as task,
        ):
            result = await _reindex_sweep()
        assert result == {"queued": 1}
        task.delay.assert_called_once_with("a1", "u1", {"chunk_size": 256, "overlap": 32})

    @pytest.mark.asyncio
    async def test_enqueue_failure_is_isolated_per_item(self, tmp_path):
        f1 = tmp_path / "a.md"
        f2 = tmp_path / "b.md"
        f1.write_text("v1", encoding="utf-8")
        f2.write_text("v1", encoding="utf-8")
        items = [
            _knowledge_item("a1", "u1", str(f1), indexed=False, updated_at=datetime.now(UTC)),
            _knowledge_item("a2", "u1", str(f2), indexed=False, updated_at=datetime.now(UTC)),
        ]
        session = _session_with_knowledge_items(items)
        with (
            patch("core.infra.database.get_session_factory", return_value=lambda: _SessionCtx(session)),
            patch("tasks.registry.index_knowledge_item") as task,
        ):
            task.delay.side_effect = [RuntimeError("broker down"), MagicMock()]
            result = await _reindex_sweep()
        assert result == {"queued": 1}
        assert task.delay.call_count == 2
