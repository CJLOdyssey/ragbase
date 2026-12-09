"""检索日志必须能靠游标翻页，且不重复计算总数。

改前用 OFFSET 翻页，深页要扫过并丢弃 offset 行；每页还重跑一次 count(*)。
"""

import asyncio
from unittest.mock import patch

import pytest
from repository import retrieval_logs as repo
from repository.retrieval_logs import create_retrieval_log, paginate_retrieval_logs
from sqlalchemy.ext.asyncio import AsyncSession

pytestmark = pytest.mark.unit

USER = "b14_cursor_user"
# (user_id, all_users, min_hit_count, max_latency_ms, empty_only, since_hours, since, until, q)
CACHE_KEY = (USER, False, None, None, False, None, None, None, "")


async def _seed(count: int) -> None:
    for i in range(count):
        await create_retrieval_log(
            user_id=USER, query=f"查询{i}", latency_ms=100 + i, hit_count=i % 3
        )


class _SqlSpy:
    """记录一次请求里 ORM 实际发出的语句。"""

    def __init__(self) -> None:
        self.statements: list[str] = []
        self._original = AsyncSession.execute

    async def __aenter__(self):
        async def execute(session, statement, *args, **kwargs):  # noqa: ANN001
            self.statements.append(str(statement))
            return await self._original(session, statement, *args, **kwargs)

        self._patch = patch.object(AsyncSession, "execute", execute)
        self._patch.start()
        return self

    async def __aexit__(self, *exc) -> None:  # noqa: ANN002
        self._patch.stop()


async def test_cursor_pages_are_contiguous():
    await _seed(25)

    first = await paginate_retrieval_logs(USER, page_size=10)
    assert len(first.items) == 10
    assert first.total == 25
    assert first.next_cursor

    second = await paginate_retrieval_logs(
        USER, page_size=10, cursor=first.next_cursor
    )
    assert len(second.items) == 10
    assert second.next_cursor

    third = await paginate_retrieval_logs(
        USER, page_size=10, cursor=second.next_cursor
    )
    assert len(third.items) == 5
    assert third.next_cursor is None

    ids = [row.id for row in first.items + second.items + third.items]
    assert len(set(ids)) == 25


async def test_cursor_query_has_no_offset():
    await _seed(6)
    first = await paginate_retrieval_logs(USER, page_size=2)

    async with _SqlSpy() as spy:
        await paginate_retrieval_logs(USER, page_size=2, cursor=first.next_cursor)

    selects = [s for s in spy.statements if "FROM retrieval_logs" in s]
    assert selects
    assert all("OFFSET" not in s.upper() for s in selects)


async def test_total_cached_between_pages():
    await _seed(12)

    first = await paginate_retrieval_logs(USER, page_size=5)
    stamp = repo._total_cache[CACHE_KEY][0]

    await asyncio.sleep(0.01)
    second = await paginate_retrieval_logs(
        USER, page_size=5, cursor=first.next_cursor
    )

    assert second.total == 12
    # 时间戳未刷新 = 第二页没有重跑 count(*)
    assert repo._total_cache[CACHE_KEY][0] == stamp


async def test_write_invalidates_total_cache():
    await _seed(3)
    first = await paginate_retrieval_logs(USER, page_size=10)
    assert first.total == 3
    assert CACHE_KEY in repo._total_cache

    await _seed(1)

    assert CACHE_KEY not in repo._total_cache
    after = await paginate_retrieval_logs(USER, page_size=10)
    assert after.total == 4
