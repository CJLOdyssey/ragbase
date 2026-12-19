"""导入→索引链路缺口回归：心跳续租、向量原子替换、分块上限标记。"""

import asyncio
from contextlib import suppress
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest

pytestmark = pytest.mark.unit


@pytest.mark.asyncio
async def test_renew_lease_refreshes_lock_and_progress():
    calls: list[tuple[str, str]] = []

    async def _refresh(item_id: str, *, token: str | None = None) -> bool:
        assert token == "tok-1"
        calls.append(("lock", item_id))
        return True

    async def _touch(item_id: str) -> bool:
        calls.append(("progress", item_id))
        return True

    with (
        patch("tasks.index_knowledge_item._HEARTBEAT_INTERVAL_SECONDS", 0.01),
        patch("repository.index_progress.INDEX_LOCK_RENEW_INTERVAL_SECONDS", 0.01),
        patch("repository.index_progress.refresh_index_lock", side_effect=_refresh),
        patch("repository.index_progress.touch_index_progress", side_effect=_touch),
    ):
        from tasks.index_knowledge_item import _renew_index_lease

        task = asyncio.create_task(_renew_index_lease("a1", "tok-1"))
        try:
            await asyncio.sleep(0.035)
        finally:
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task

    assert calls.count(("lock", "a1")) >= 2
    assert calls.count(("progress", "a1")) >= 2


@pytest.mark.asyncio
async def test_index_wrapper_releases_own_lock_token():
    acquire = AsyncMock(return_value=True)
    release = AsyncMock()
    with (
        patch("repository.index_progress.acquire_index_lock", acquire),
        patch("repository.index_progress.release_index_lock", release),
        patch(
            "tasks.index_knowledge_item._index_knowledge_item_locked",
            AsyncMock(return_value={"indexed": True, "chunks": 1}),
        ),
        patch("tasks.index_knowledge_item._renew_index_lease", AsyncMock(return_value=None)),
    ):
        from tasks.index_knowledge_item import _index_knowledge_item

        result = await _index_knowledge_item("a1", "u1")

    assert result == {"indexed": True, "chunks": 1}
    token = acquire.await_args.kwargs["token"]
    assert token
    assert release.await_args.kwargs["token"] == token


class _SessionCtx:
    def __init__(self, session):
        self._session = session

    async def __aenter__(self):
        return self._session

    async def __aexit__(self, *args):
        return False


def _chunk(idx: int) -> SimpleNamespace:
    return SimpleNamespace(
        id=f"c{idx}",
        embedding=[0.1, 0.2],
        metadata={"knowledge_item_id": "a1", "embed_model": "m"},
        tags=[],
        session_id="s1",
        run_id=None,
        text=f"text-{idx}",
    )


@pytest.mark.asyncio
async def test_store_add_replaces_in_single_transaction_with_batches():
    from rag.rag_store import PgVectorStore

    session = AsyncMock()
    store = PgVectorStore()
    with (
        patch.object(store, "_ensure_table", AsyncMock()),
        patch(
            "core.infra.database.get_session_factory",
            return_value=lambda: _SessionCtx(session),
        ),
        patch("rag.rag_store.VECTOR_INSERT_BATCH_SIZE", 2),
    ):
        await store.add(
            [_chunk(i) for i in range(5)],
            user_id="u1",
            replace_knowledge_item_id="a1",
        )

    calls = session.execute.await_args_list
    assert "DELETE FROM vector_chunks" in str(calls[0].args[0])
    assert calls[0].args[1] == {"aid": "a1", "uid": "u1"}
    batch_sizes = [len(call.args[1]) for call in calls[1:]]
    assert batch_sizes == [2, 2, 1]
    session.commit.assert_awaited_once()


@pytest.mark.asyncio
async def test_store_add_failure_does_not_commit_partial_batches():
    from rag.rag_store import PgVectorStore

    session = AsyncMock()
    session.execute.side_effect = [None, RuntimeError("insert failed")]
    store = PgVectorStore()
    with (
        patch.object(store, "_ensure_table", AsyncMock()),
        patch(
            "core.infra.database.get_session_factory",
            return_value=lambda: _SessionCtx(session),
        ),
        patch("rag.rag_store.VECTOR_INSERT_BATCH_SIZE", 2),
    ):
        with pytest.raises(RuntimeError, match="insert failed"):
            await store.add(
                [_chunk(0), _chunk(1), _chunk(2)],
                user_id="u1",
                replace_knowledge_item_id="a1",
            )

    session.commit.assert_not_awaited()


def test_build_chunks_marks_truncation_in_stats():
    from rag.rag_index_config import build_chunks

    plan = SimpleNamespace(param_mode="custom")
    oversized = [SimpleNamespace(id=f"raw-{i}", tags=[]) for i in range(2005)]
    stats: dict[str, object] = {}
    with (
        patch("rag.rag_index_config.needs_chunking", return_value=True),
        patch("rag.rag_index_config._custom_chunks", return_value=oversized),
    ):
        chunks = build_chunks("dummy", plan, "knowledge_item:a1", stats)

    assert len(chunks) == 2000
    assert stats == {"truncated": True, "max_chunks": 2000}
