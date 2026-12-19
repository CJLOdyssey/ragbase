"""GET /api/knowledge-items 会暴露持久化的索引失败状态（indexError）。

索引失败过去只存在于 Redis 进度键中（10 分钟 TTL），因此失败的知识条目
在 UI 中降级为"未索引"。现在失败原因是一列持久化字段，
必须能通过列表端点完整往返。
"""

import pytest
from core.infra.database import get_session_factory
from fastapi.testclient import TestClient
from orm import KnowledgeItemDB


async def _add_knowledge_item(knowledge_item_id: str, name: str, **extra: object) -> None:
    factory = get_session_factory()
    async with factory() as session:
        session.add(
            KnowledgeItemDB(
                id=knowledge_item_id,
                user_id="admin-login",
                name=name,
                knowledge_item_type="document",
                size_bytes=47,
                storage_path=f"/tmp/{name}",
                **extra,  # type: ignore[arg-type]
            )
        )
        await session.commit()


@pytest.mark.asyncio
async def test_list_knowledge_items_returns_index_error(client: TestClient):
    await _add_knowledge_item(
        "a-err",
        "hello.pdf",
        indexed=False,
        index_error="startxref not found",
    )
    resp = client.get("/api/knowledge-items")
    assert resp.status_code == 200
    items = {a["id"]: a for a in resp.json()["items"]}
    assert items["a-err"]["indexed"] is False
    assert items["a-err"]["indexError"] == "startxref not found"


@pytest.mark.asyncio
async def test_list_knowledge_items_returns_parse_config_snapshot(client: TestClient):
    """参数快照必须能往返：前端据此回填「调整训练参数」表单。"""
    await _add_knowledge_item(
        "a-snap",
        "snap.pdf",
        parse_config={"chunk_size": 800, "overlap": 80, "processing_mode": "qa"},
    )
    await _add_knowledge_item("a-nosnap", "plain.pdf")

    resp = client.get("/api/knowledge-items")
    assert resp.status_code == 200
    items = {a["id"]: a for a in resp.json()["items"]}
    assert items["a-snap"]["parseConfig"] == {
        "chunk_size": 800,
        "overlap": 80,
        "processing_mode": "qa",
    }
    assert items["a-nosnap"]["parseConfig"] is None


@pytest.mark.asyncio
async def test_list_knowledge_items_returns_page_metadata_and_rejects_bad_bounds(client: TestClient):
    await _add_knowledge_item("a-page-1", "one.pdf")
    await _add_knowledge_item("a-page-2", "two.pdf")

    resp = client.get("/api/knowledge-items?page=1&page_size=1")
    assert resp.status_code == 200
    body = resp.json()
    assert set(body) == {"items", "total", "page", "page_size"}
    assert body["total"] == 2
    assert body["page"] == 1
    assert body["page_size"] == 1
    assert len(body["items"]) == 1

    for query in ("page=0", "page_size=0", "page_size=101"):
        invalid = client.get(f"/api/knowledge-items?{query}")
        assert invalid.status_code == 422
        assert invalid.json()["detail"]["error"]["code"] == "GENERAL_004"


@pytest.mark.asyncio
async def test_list_knowledge_items_filters_by_knowledge_base(client: TestClient):
    await _add_knowledge_item("a-kb-1", "one.pdf", knowledge_base_id="kb-1")
    await _add_knowledge_item("a-kb-2", "two.pdf", knowledge_base_id="kb-2")
    await _add_knowledge_item("a-none", "loose.pdf")

    resp = client.get("/api/knowledge-items?knowledge_base_id=kb-1")
    assert resp.status_code == 200
    body = resp.json()
    assert body["total"] == 1
    assert [item["id"] for item in body["items"]] == ["a-kb-1"]


@pytest.mark.asyncio
async def test_list_knowledge_items_without_failure_has_null_index_error(client: TestClient):
    await _add_knowledge_item("a-ok", "ok.pdf", indexed=True)
    resp = client.get("/api/knowledge-items")
    assert resp.status_code == 200
    items = {a["id"]: a for a in resp.json()["items"]}
    assert items["a-ok"]["indexed"] is True
    assert items["a-ok"]["indexError"] is None
