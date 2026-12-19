"""retrieval_logs 路由测试。"""

import csv
import io

import pytest
from core.infra.database import (
    get_session_factory,
)
from fastapi.testclient import TestClient
from orm import (
    KnowledgeBaseDB,
    KnowledgeItemDB,
)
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

    response = client.get("/api/retrieval-logs?page_size=2")
    assert response.status_code == 200
    data = response.json()
    assert data["total"] == 5
    assert len(data["items"]) == 2
    assert data["nextCursor"]

    next_response = client.get(
        f"/api/retrieval-logs?page_size=2&cursor={data['nextCursor']}"
    )
    assert next_response.status_code == 200
    next_data = next_response.json()
    assert next_data["total"] == 5
    assert len(next_data["items"]) == 2
    assert {i["id"] for i in data["items"]}.isdisjoint(
        {i["id"] for i in next_data["items"]}
    )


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
    # 基线范围：即使没有行匹配过滤条件，慢档仍保留（500ms 落入 0.5-1s）。
    slow_bucket = next(
        b for b in data["latencyDistribution"] if b["range"] == "0.5-1s"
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


@pytest.mark.asyncio
async def test_keyword_search_filters_query(client: TestClient):
    """q 应能按查询内容定位日志。"""
    await create_retrieval_log(
        user_id="admin-login", query="年假可以跨年吗", latency_ms=100, hit_count=1
    )
    await create_retrieval_log(
        user_id="admin-login", query="部署手册在哪里", latency_ms=100, hit_count=1
    )

    response = client.get("/api/retrieval-logs?q=年假")
    assert response.status_code == 200
    data = response.json()
    assert data["total"] == 1
    assert data["items"][0]["query"] == "年假可以跨年吗"


@pytest.mark.asyncio
async def test_scope_all_returns_cross_user_logs(client: TestClient):
    """scope=all（管理员）应聚合所有用户的日志，并标注归属。"""
    await create_retrieval_log(
        user_id="admin-login", query="我的查询", latency_ms=100, hit_count=1
    )
    await create_retrieval_log(
        user_id="ghost-user", query="别人的查询", latency_ms=100, hit_count=0
    )

    mine = client.get("/api/retrieval-logs?scope=mine")
    assert mine.status_code == 200
    assert mine.json()["total"] == 1

    all_scope = client.get("/api/retrieval-logs?scope=all")
    assert all_scope.status_code == 200
    data = all_scope.json()
    assert data["total"] == 2
    users = {item["userId"] for item in data["items"]}
    assert users == {"admin-login", "ghost-user"}
    mine_item = next(
        item for item in data["items"] if item["userId"] == "admin-login"
    )
    assert mine_item["userName"] == "admin-login"


@pytest.mark.asyncio
async def test_sources_include_knowledge_base_name(client: TestClient):
    """来源要能回查到知识库名，而不是把素材名当知识库。"""
    factory = get_session_factory()
    async with factory() as session:
        session.add(
            KnowledgeBaseDB(id="kb-1", user_id="admin-login", name="制度库")
        )
        session.add(
            KnowledgeItemDB(
                id="item-1",
                user_id="admin-login",
                name="请假与考勤制度.txt",
                storage_path="/tmp/leave.txt",
                knowledge_base_id="kb-1",
            )
        )
        await session.commit()

    await create_retrieval_log(
        user_id="admin-login",
        query="年假可以跨年吗",
        latency_ms=100,
        hit_count=1,
        sources=[
            {
                "knowledge_item_id": "item-1",
                "knowledge_item_name": "请假与考勤制度.txt",
                "similarity": 0.55,
                "text": "年假原则上不跨年结转。",
            }
        ],
    )

    response = client.get("/api/retrieval-logs")
    assert response.status_code == 200
    source = response.json()["items"][0]["sources"][0]
    # 嵌套 sources 保持快照字段的 snake_case 结构与前端类型一致。
    assert source["knowledge_base_id"] == "kb-1"
    assert source["knowledge_base_name"] == "制度库"
    # 正文摘要随来源一并返回，供展开层判断召回质量。
    assert source["text"] == "年假原则上不跨年结转。"


@pytest.mark.asyncio
async def test_latency_distribution_uses_monitoring_bins(client: TestClient):
    """延迟分档必须与质量监控一致（六档且空档补零）。"""
    await create_retrieval_log(
        user_id="admin-login", query="极快", latency_ms=120, hit_count=1
    )
    await create_retrieval_log(
        user_id="admin-login", query="超慢", latency_ms=9000, hit_count=1
    )

    response = client.get("/api/retrieval-logs/stats")
    assert response.status_code == 200
    data = response.json()
    assert [b["range"] for b in data["latencyDistribution"]] == [
        "<0.5s",
        "0.5-1s",
        "1-2s",
        "2-4s",
        "4-8s",
        "≥8s",
    ]
    fast_bucket = data["latencyDistribution"][0]
    slow_bucket = data["latencyDistribution"][-1]
    assert fast_bucket["count"] == 1
    assert slow_bucket["count"] == 1
    assert data["latencyPercentiles"]["p90"] == 9000


@pytest.mark.asyncio
async def test_export_csv_respects_filters(client: TestClient):
    """导出应按当前筛选输出 CSV，带 BOM 且可直接解析。"""
    await create_retrieval_log(
        user_id="admin-login", query="有召回", latency_ms=100, hit_count=2
    )
    await create_retrieval_log(
        user_id="admin-login", query="空召回", latency_ms=100, hit_count=0
    )

    response = client.get("/api/retrieval-logs/export?empty_only=true")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/csv")
    assert "attachment" in response.headers["content-disposition"]
    text = response.text
    assert text.startswith("\ufeff")

    rows = list(csv.reader(io.StringIO(text.lstrip("\ufeff"))))
    assert rows[0][0] == "时间"
    assert rows[0][2] == "知识库"
    assert len(rows) == 2
    assert rows[1][1] == "空召回"
