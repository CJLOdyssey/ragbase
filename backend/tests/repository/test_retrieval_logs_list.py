"""检索日志 repository 测试。"""

import pytest

pytestmark = pytest.mark.unit

from core.infra.database import get_session_factory
from orm import RetrievalLogDB
from repository.retrieval_logs import (
    create_retrieval_log,
    paginate_retrieval_logs,
)


async def _paginate(user_id: str, *, page_size: int = 20, **kwargs):
    paged = await paginate_retrieval_logs(
        user_id=user_id, page_size=page_size, **kwargs
    )
    return paged.items, paged.total


class TestCreateRetrievalLog:
    async def test_create_log(self):
        """应能创建检索日志条目。"""
        await create_retrieval_log(
            user_id="test_user",
            query="测试查询",
            latency_ms=100,
            hit_count=3,
            sources=[{"knowledge_item_id": "a1", "knowledge_item_name": "test.md", "similarity": 0.9}],
        )

        # 通过查询数据库验证
        factory = get_session_factory()
        async with factory() as session:
            from sqlalchemy import select
            result = await session.execute(
                select(RetrievalLogDB).where(
                    RetrievalLogDB.user_id == "test_user",
                    RetrievalLogDB.query == "测试查询"
                )
            )
            log = result.scalar_one_or_none()

        assert log is not None
        assert log.user_id == "test_user"
        assert log.query == "测试查询"
        assert log.latency_ms == 100
        assert log.hit_count == 3

    async def test_create_log_with_session(self):
        """应能创建带 session_id 的日志。"""
        await create_retrieval_log(
            user_id="test_user",
            session_id="session_123",
            query="测试",
            latency_ms=50,
            hit_count=1,
        )

        # Verify by querying the database
        factory = get_session_factory()
        async with factory() as session:
            from sqlalchemy import select
            result = await session.execute(
                select(RetrievalLogDB).where(
                    RetrievalLogDB.session_id == "session_123"
                )
            )
            log = result.scalar_one_or_none()

        assert log is not None
        assert log.session_id == "session_123"


class TestListRetrievalLogs:
    async def test_list_empty(self):
        """没有日志时应返回空列表。"""
        logs, total = await _paginate(user_id="nonexistent_user")
        assert logs == []
        assert total == 0

    async def test_list_with_logs(self):
        """应能列出用户的日志。"""
        # Create some logs
        await create_retrieval_log(
            user_id="test_user",
            query="查询1",
            latency_ms=100,
            hit_count=2,
        )
        await create_retrieval_log(
            user_id="test_user",
            query="查询2",
            latency_ms=200,
            hit_count=1,
        )

        logs, total = await _paginate(user_id="test_user")
        assert total == 2
        assert len(logs) == 2
        assert all(log.user_id == "test_user" for log in logs)

    async def test_list_pagination(self):
        """应支持分页。"""
        # Create 5 logs
        for i in range(5):
            await create_retrieval_log(
                user_id="test_user",
                query=f"查询{i}",
                latency_ms=100 + i * 10,
                hit_count=i,
            )

        first = await paginate_retrieval_logs(user_id="test_user", page_size=2)
        assert first.total == 5
        assert len(first.items) == 2
        assert first.next_cursor

        second = await paginate_retrieval_logs(
            user_id="test_user",
            page_size=2,
            cursor=first.next_cursor,
        )
        assert second.total == 5
        assert len(second.items) == 2
        assert {log.id for log in first.items}.isdisjoint(
            {log.id for log in second.items}
        )

    async def test_list_filter_empty_only(self):
        """应过滤命中数为零的日志。"""
        await create_retrieval_log(
            user_id="test_user",
            query="有结果",
            latency_ms=100,
            hit_count=2,
        )
        await create_retrieval_log(
            user_id="test_user",
            query="无结果",
            latency_ms=50,
            hit_count=0,
        )

        logs, total = await _paginate(
            user_id="test_user",
            empty_only=True,
        )
        assert total == 1
        assert logs[0].hit_count == 0

    async def test_list_filter_min_hit_count(self):
        """应按最小命中数过滤日志。"""
        await create_retrieval_log(
            user_id="test_user",
            query="查询1",
            latency_ms=100,
            hit_count=1,
        )
        await create_retrieval_log(
            user_id="test_user",
            query="查询2",
            latency_ms=100,
            hit_count=3,
        )

        logs, total = await _paginate(
            user_id="test_user",
            min_hit_count=2,
        )
        assert total == 1
        assert logs[0].hit_count == 3

    async def test_list_filter_max_latency(self):
        """应按最大延迟过滤日志。"""
        await create_retrieval_log(
            user_id="test_user",
            query="快速查询",
            latency_ms=50,
            hit_count=1,
        )
        await create_retrieval_log(
            user_id="test_user",
            query="慢查询",
            latency_ms=500,
            hit_count=1,
        )

        logs, total = await _paginate(
            user_id="test_user",
            max_latency_ms=100,
        )
        assert total == 1
        assert logs[0].latency_ms == 50

    async def test_list_keyword_search(self):
        """q 应做大小写不敏感的查询内容模糊匹配。"""
        await create_retrieval_log(
            user_id="test_user",
            query="年假可以跨年吗",
            latency_ms=100,
            hit_count=2,
        )
        await create_retrieval_log(
            user_id="test_user",
            query="部署手册在哪里",
            latency_ms=100,
            hit_count=2,
        )

        logs, total = await _paginate(user_id="test_user", q="年假")
        assert total == 1
        assert logs[0].query == "年假可以跨年吗"

    async def test_keyword_search_escapes_wildcards(self):
        """% / _ 按普通字符处理，不扩大命中范围。"""
        await create_retrieval_log(
            user_id="test_user",
            query="普通查询",
            latency_ms=100,
            hit_count=1,
        )

        logs, total = await _paginate(user_id="test_user", q="%")
        assert total == 0
        assert logs == []

    async def test_list_all_users_scope(self):
        """all_users=True 时不加 user_id 条件（供审计角色跨用户查看）。"""
        await create_retrieval_log(
            user_id="alice",
            query="a",
            latency_ms=100,
            hit_count=1,
        )
        await create_retrieval_log(
            user_id="bob",
            query="b",
            latency_ms=100,
            hit_count=1,
        )

        logs, total = await _paginate(user_id="alice", all_users=True)
        assert total == 2
        assert {log.user_id for log in logs} == {"alice", "bob"}
