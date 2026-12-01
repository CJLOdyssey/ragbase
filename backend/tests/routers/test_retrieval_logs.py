"""retrieval_logs 路由测试。"""

import pytest
from fastapi.testclient import TestClient
from repository.retrieval_logs import create_retrieval_log


@pytest.mark.asyncio
async def test_get_retrieval_logs_empty(client: TestClient):
    """没有日志时应返回空列表。"""
    response = client.get("/api/retrieval-logs")
    assert response.status_code == 200
    data = response.json()
    assert data["items"] == []
    assert data["total"] == 0


@pytest.mark.asyncio
async def test_get_retrieval_logs_with_data(client: TestClient):
    """应返回当前用户的日志。"""
    # 造一些日志数据
    await create_retrieval_log(
        user_id="admin-login",
        query="测试查询1",
        latency_ms=100,
        hit_count=2,
    )
    await create_retrieval_log(
        user_id="admin-login",
        query="测试查询2",
        latency_ms=200,
        hit_count=1,
    )

    response = client.get("/api/retrieval-logs")
    assert response.status_code == 200
    data = response.json()
    assert data["total"] == 2
    assert len(data["items"]) == 2


@pytest.mark.asyncio
async def test_get_retrieval_logs_pagination(client: TestClient):
    """应支持分页。"""
    # 造 5 条日志
    for i in range(5):
        await create_retrieval_log(
            user_id="admin-login",
            query=f"查询{i}",
            latency_ms=100 + i * 10,
            hit_count=i,
        )

    # 取第 1 页
    response = client.get("/api/retrieval-logs?page=1&page_size=2")
    assert response.status_code == 200
    data = response.json()
    assert data["total"] == 5
    assert len(data["items"]) == 2

    # 取第 2 页
    response = client.get("/api/retrieval-logs?page=2&page_size=2")
    assert response.status_code == 200
    data = response.json()
    assert data["total"] == 5
    assert len(data["items"]) == 2


@pytest.mark.asyncio
async def test_get_retrieval_logs_filter_empty_only(client: TestClient):
    """应过滤命中数为零的日志。"""
    await create_retrieval_log(
        user_id="admin-login",
        query="有结果",
        latency_ms=100,
        hit_count=2,
    )
    await create_retrieval_log(
        user_id="admin-login",
        query="无结果",
        latency_ms=50,
        hit_count=0,
    )

    response = client.get("/api/retrieval-logs?empty_only=true")
    assert response.status_code == 200
    data = response.json()
    assert data["total"] == 1
    assert data["items"][0]["hitCount"] == 0


@pytest.mark.asyncio
async def test_get_retrieval_logs_filter_min_hit_count(client: TestClient):
    """应按最小命中数过滤日志。"""
    await create_retrieval_log(
        user_id="admin-login",
        query="查询1",
        latency_ms=100,
        hit_count=1,
    )
    await create_retrieval_log(
        user_id="admin-login",
        query="查询2",
        latency_ms=100,
        hit_count=3,
    )

    response = client.get("/api/retrieval-logs?min_hit_count=2")
    assert response.status_code == 200
    data = response.json()
    assert data["total"] == 1
    assert data["items"][0]["hitCount"] == 3


@pytest.mark.asyncio
async def test_get_retrieval_logs_filter_max_latency(client: TestClient):
    """应按最大延迟过滤日志。"""
    await create_retrieval_log(
        user_id="admin-login",
        query="快速查询",
        latency_ms=50,
        hit_count=1,
    )
    await create_retrieval_log(
        user_id="admin-login",
        query="慢查询",
        latency_ms=500,
        hit_count=1,
    )

    response = client.get("/api/retrieval-logs?max_latency_ms=100")
    assert response.status_code == 200
    data = response.json()
    assert data["total"] == 1
    assert data["items"][0]["latencyMs"] == 50


@pytest.mark.asyncio
async def test_cursor_pagination_returns_next_cursor(client: TestClient):
    """首屏应返回 nextCursor，用游标翻页不重复。"""
    for i in range(5):
        await create_retrieval_log(
            user_id="admin-login",
            query=f"游标查询{i}",
            latency_ms=100,
            hit_count=1,
        )

    first = client.get("/api/retrieval-logs?page_size=2")
    assert first.status_code == 200
    body = first.json()
    assert len(body["items"]) == 2
    assert body["nextCursor"]

    second = client.get(f"/api/retrieval-logs?page_size=2&cursor={body['nextCursor']}")
    assert second.status_code == 200
    second_body = second.json()
    assert len(second_body["items"]) == 2
    first_ids = {item["id"] for item in body["items"]}
    second_ids = {item["id"] for item in second_body["items"]}
    assert first_ids.isdisjoint(second_ids)


@pytest.mark.asyncio
async def test_invalid_cursor_returns_400(client: TestClient):
    """非法游标应明确拒绝，而不是静默回退首页。"""
    response = client.get("/api/retrieval-logs?cursor=not-a-cursor")
    assert response.status_code == 400


@pytest.mark.asyncio
async def test_stats_hit_rate_not_degenerate_under_empty_only(client: TestClient):
    """命中率必须保持以基线为范围：仅为空的过滤器不应将其固定为 100%。"""
    await create_retrieval_log(
        user_id="admin-login",
        query="有结果",
        latency_ms=100,
        hit_count=2,
    )
    await create_retrieval_log(
        user_id="admin-login",
        query="无结果",
        latency_ms=50,
        hit_count=0,
    )

    response = client.get("/api/retrieval-logs/stats?empty_only=true")
    assert response.status_code == 200
    hit_rate = response.json()["hitRate"]
    # 基线范围：两行都计数，使用真实比率 —— 不是过滤后的恒真值。
    assert hit_rate["total"] == 2
    assert hit_rate["emptyRecall"] == 1
    assert hit_rate["hitRecall"] == 1
    assert hit_rate["emptyRecallRate"] == 50.0


@pytest.mark.asyncio
async def test_stats_latency_distribution_full_under_max_latency(client: TestClient):
    """当最大延迟过滤器隐藏慢行时，延迟分布仍须保留所有分桶。"""
    await create_retrieval_log(
        user_id="admin-login",
        query="快速查询",
        latency_ms=50,
        hit_count=1,
    )
    await create_retrieval_log(
        user_id="admin-login",
        query="慢查询",
        latency_ms=500,
        hit_count=1,
    )

    response = client.get("/api/retrieval-logs/stats?max_latency_ms=100")
    assert response.status_code == 200
    data = response.json()
    # 基线范围：即使没有行匹配过滤条件，>300ms 分桶仍保留。
    slow_bucket = next(
        b for b in data["latencyDistribution"] if b["range"] == ">300ms"
    )
    assert slow_bucket["count"] == 1
    assert data["hitRate"]["total"] == 2


@pytest.mark.asyncio
async def test_stats_trend_daily_subset_scope_under_empty_only(client: TestClient):
    """调用量趋势/每日活跃度应遵循过滤条件（子集范围）。"""
    await create_retrieval_log(
        user_id="admin-login",
        query="有结果",
        latency_ms=100,
        hit_count=2,
    )
    await create_retrieval_log(
        user_id="admin-login",
        query="无结果",
        latency_ms=50,
        hit_count=0,
    )

    response = client.get("/api/retrieval-logs/stats?empty_only=true")
    assert response.status_code == 200
    data = response.json()
    # 子集范围：耗时聚合中只出现空召回那一行。
    assert sum(p["count"] for p in data["volumeTrend"]) == 1
    assert sum(d["count"] for d in data["dailyActivity"]) == 1
