"""GET /api/assets 会暴露持久化的索引失败状态（indexError）。

索引失败过去只存在于 Redis 进度键中（10 分钟 TTL），因此失败的资产
在 UI 中降级为"未索引"。现在失败原因是一列持久化字段，
必须能通过列表端点完整往返。
"""

import pytest
from core.infra.database import AssetDB, get_session_factory
from fastapi.testclient import TestClient


async def _add_asset(asset_id: str, name: str, **extra: object) -> None:
    factory = get_session_factory()
    async with factory() as session:
        session.add(
            AssetDB(
                id=asset_id,
                user_id="admin-login",
                name=name,
                asset_type="document",
                size_bytes=47,
                storage_path=f"/tmp/{name}",
                **extra,  # type: ignore[arg-type]
            )
        )
        await session.commit()


@pytest.mark.asyncio
async def test_list_assets_returns_index_error(client: TestClient):
    await _add_asset(
        "a-err",
        "hello.pdf",
        indexed=False,
        index_error="startxref not found",
    )
    resp = client.get("/api/assets")
    assert resp.status_code == 200
    items = {a["id"]: a for a in resp.json()["items"]}
    assert items["a-err"]["indexed"] is False
    assert items["a-err"]["indexError"] == "startxref not found"


@pytest.mark.asyncio
async def test_list_assets_returns_page_metadata_and_rejects_bad_bounds(client: TestClient):
    await _add_asset("a-page-1", "one.pdf")
    await _add_asset("a-page-2", "two.pdf")

    resp = client.get("/api/assets?page=1&page_size=1")
    assert resp.status_code == 200
    body = resp.json()
    assert set(body) == {"items", "total", "page", "page_size"}
    assert body["total"] == 2
    assert body["page"] == 1
    assert body["page_size"] == 1
    assert len(body["items"]) == 1

    for query in ("page=0", "page_size=0", "page_size=101"):
        invalid = client.get(f"/api/assets?{query}")
        assert invalid.status_code == 422
        assert invalid.json()["detail"]["error"]["code"] == "GENERAL_004"


@pytest.mark.asyncio
async def test_list_assets_without_failure_has_null_index_error(client: TestClient):
    await _add_asset("a-ok", "ok.pdf", indexed=True)
    resp = client.get("/api/assets")
    assert resp.status_code == 200
    items = {a["id"]: a for a in resp.json()["items"]}
    assert items["a-ok"]["indexed"] is True
    assert items["a-ok"]["indexError"] is None
