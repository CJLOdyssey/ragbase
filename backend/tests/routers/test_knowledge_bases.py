"""knowledge_bases 路由测试。"""

from datetime import UTC, datetime

import pytest
from core.infra.database import AssetDB, get_session_factory
from fastapi.testclient import TestClient
from routers.models import ModelInfo


@pytest.fixture(autouse=True)
def _fake_embedding_models(monkeypatch):
    """植入一条支持嵌入的模型记录，用于 embed_model 校验。"""

    async def fake_get_user_models(user_id: str) -> list[ModelInfo]:
        return [
            ModelInfo(
                id="bge-m3", label="bge-m3", provider="siliconflow", type="embedding"
            )
        ]

    monkeypatch.setattr("routers.models.get_user_models", fake_get_user_models)


@pytest.mark.asyncio
async def test_list_knowledge_bases_empty(client: TestClient):
    """没有知识库时应返回空列表。"""
    response = client.get("/api/knowledge-bases")
    assert response.status_code == 200
    data = response.json()
    assert data == []


@pytest.mark.asyncio
async def test_create_knowledge_base(client: TestClient):
    """应创建新的知识库。"""
    response = client.post(
        "/api/knowledge-bases",
        json={
            "name": "Test KB",
            "description": "Test description",
            "embedModel": "bge-m3",
        },
    )
    assert response.status_code == 201
    data = response.json()
    assert data["name"] == "Test KB"
    assert data["description"] == "Test description"
    assert data["embedModel"] == "bge-m3"
    assert "id" in data
    assert "createdAt" in data
    assert "updatedAt" in data


@pytest.mark.asyncio
async def test_create_knowledge_base_requires_embed_model(client: TestClient):
    """缺少 embed_model 时应被拒绝（422）。"""
    response = client.post(
        "/api/knowledge-bases", json={"name": "No Model KB"}
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_create_knowledge_base_rejects_unknown_model(client: TestClient):
    """未在任何生效 key 中声明的模型必须被拒绝（400）。"""
    response = client.post(
        "/api/knowledge-bases",
        json={"name": "KB", "embedModel": "not-a-real-model"},
    )
    assert response.status_code == 400


@pytest.mark.asyncio
async def test_create_knowledge_base_rejects_long_name(client: TestClient):
    """超长 name 在 schema 层拒绝（422），不再静默截断。"""
    response = client.post(
        "/api/knowledge-bases",
        json={"name": "x" * 257, "description": "Test", "embedModel": "bge-m3"},
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_create_knowledge_base_strips_whitespace(client: TestClient):
    """应去除 name 首尾的空白字符。"""
    response = client.post(
        "/api/knowledge-bases",
        json={"name": "  Test KB  ", "description": "Test", "embedModel": "bge-m3"},
    )
    assert response.status_code == 201
    data = response.json()
    assert data["name"] == "Test KB"


@pytest.mark.asyncio
async def test_update_knowledge_base(client: TestClient):
    """应更新知识库的 name 和 description。"""
    # 先创建一个知识库
    create_response = client.post(
        "/api/knowledge-bases",
        json={"name": "Original", "description": "Original desc", "embedModel": "bge-m3"},
    )
    kb_id = create_response.json()["id"]

    # 更新它
    response = client.put(
        f"/api/knowledge-bases/{kb_id}",
        json={"name": "Updated", "description": "Updated desc"},
    )
    assert response.status_code == 200
    data = response.json()
    assert data["name"] == "Updated"
    assert data["description"] == "Updated desc"
    assert data["embedModel"] == "bge-m3"


@pytest.mark.asyncio
async def test_update_knowledge_base_partial(client: TestClient):
    """应只更新提供的字段。"""
    # 先创建一个知识库
    create_response = client.post(
        "/api/knowledge-bases",
        json={"name": "Original", "description": "Original desc", "embedModel": "bge-m3"},
    )
    kb_id = create_response.json()["id"]

    # 仅更新名称
    response = client.put(
        f"/api/knowledge-bases/{kb_id}",
        json={"name": "Updated"}
    )
    assert response.status_code == 200
    data = response.json()
    assert data["name"] == "Updated"
    assert data["description"] == "Original desc"


@pytest.mark.asyncio
async def test_update_knowledge_base_not_found(client: TestClient):
    """更新不存在的 KB 时应返回 404。"""
    response = client.put(
        "/api/knowledge-bases/nonexistent",
        json={"name": "Updated"}
    )
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_delete_knowledge_base(client: TestClient):
    """应删除知识库。"""
    # 先创建一个知识库
    create_response = client.post(
        "/api/knowledge-bases",
        json={"name": "To Delete", "description": "Test", "embedModel": "bge-m3"},
    )
    kb_id = create_response.json()["id"]

    # 删除它
    response = client.delete(f"/api/knowledge-bases/{kb_id}")
    assert response.status_code == 200
    data = response.json()
    assert data == {"deleted": True}

    # 验证已删除
    list_response = client.get("/api/knowledge-bases")
    kbs = list_response.json()
    assert not any(kb["id"] == kb_id for kb in kbs)


@pytest.mark.asyncio
async def test_delete_knowledge_base_not_found(client: TestClient):
    """删除不存在的 KB 时应返回 404。"""
    response = client.delete("/api/knowledge-bases/nonexistent")
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_assign_asset_to_knowledge_base(client: TestClient):
    """应将资产分配到知识库。"""
    # 创建知识库
    kb_response = client.post(
        "/api/knowledge-bases",
        json={"name": "Test KB", "description": "Test", "embedModel": "bge-m3"},
    )
    kb_id = kb_response.json()["id"]

    # 创建素材

    factory = get_session_factory()
    async with factory() as session:
        asset = AssetDB(
            id="test-asset-123",
            user_id="admin-login",
            name="Test Asset",
            asset_type="text",
            storage_path="/tmp/test",
            created_at=datetime.now(UTC),
            updated_at=datetime.now(UTC),
        )
        session.add(asset)
        await session.commit()

    # 将素材分配到知识库
    response = client.post(
        "/api/assets/test-asset-123/assign-kb",
        json={"knowledgeBaseId": kb_id}
    )
    assert response.status_code == 200
    data = response.json()
    assert data == {"assigned": True}


@pytest.mark.asyncio
async def test_unassign_asset_from_knowledge_base(client: TestClient):
    """应取消资产与知识库的关联（设为 null）。"""
    # 创建素材

    factory = get_session_factory()
    async with factory() as session:
        asset = AssetDB(
            id="test-asset-456",
            user_id="admin-login",
            name="Test Asset",
            asset_type="text",
            storage_path="/tmp/test",
            created_at=datetime.now(UTC),
            updated_at=datetime.now(UTC),
        )
        session.add(asset)
        await session.commit()

    # 取消素材分配（将 knowledge_base_id 设为 null）
    response = client.post(
        "/api/assets/test-asset-456/assign-kb",
        json={"knowledgeBaseId": None}
    )
    assert response.status_code == 200
    data = response.json()
    assert data == {"assigned": True}


@pytest.mark.asyncio
async def test_assign_asset_not_found(client: TestClient):
    """分配不存在的资产时应返回 404。"""
    response = client.post(
        "/api/assets/nonexistent/assign-kb",
        json={"knowledgeBaseId": "some-kb-id"}
    )
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_create_knowledge_base_with_parser_config(client: TestClient):
    """parserConfig 在 create → 响应之间往返保持一致。"""
    response = client.post(
        "/api/knowledge-bases",
        json={
            "name": "Cfg KB",
            "embedModel": "bge-m3",
            "parserConfig": {"chunkSize": 256, "overlap": 32},
        },
    )
    assert response.status_code == 201
    data = response.json()
    assert data["parserConfig"] == {"chunk_size": 256, "overlap": 32, "contextual_retrieval": False}


@pytest.mark.asyncio
async def test_create_knowledge_base_rejects_bad_parser_config(client: TestClient):
    """超出范围的分块参数必须被拒绝（422）。"""
    response = client.post(
        "/api/knowledge-bases",
        json={
            "name": "Bad Cfg",
            "embedModel": "bge-m3",
            "parserConfig": {"chunkSize": 10, "overlap": 5},
        },
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_assign_assets_kb_batch(client: TestClient):
    """应在一次请求中把多个资产分配给同一个 KB。"""
    kb_response = client.post(
        "/api/knowledge-bases",
        json={"name": "Batch KB", "embedModel": "bge-m3"},
    )
    kb_id = kb_response.json()["id"]

    factory = get_session_factory()
    async with factory() as session:
        for i in range(3):
            session.add(
                AssetDB(
                    id=f"batch-asset-{i}",
                    user_id="admin-login",
                    name=f"Asset {i}",
                    asset_type="text",
                    storage_path="/tmp/test",
                    created_at=datetime.now(UTC),
                    updated_at=datetime.now(UTC),
                )
            )
        await session.commit()

    response = client.post(
        "/api/assets/assign-kb/batch",
        json={
            "assetIds": ["batch-asset-0", "batch-asset-1", "batch-asset-2"],
            "knowledgeBaseId": kb_id,
        },
    )
    assert response.status_code == 200
    data = response.json()
    assert data["assignedCount"] == 3
    assert data["skippedCount"] == 0


@pytest.mark.asyncio
async def test_assign_assets_kb_batch_skips_foreign_assets(client: TestClient):
    """不属于调用者的资产会被跳过并报告。"""
    kb_response = client.post(
        "/api/knowledge-bases",
        json={"name": "Batch KB 2", "embedModel": "bge-m3"},
    )
    kb_id = kb_response.json()["id"]

    factory = get_session_factory()
    async with factory() as session:
        session.add(
            AssetDB(
                id="mine-1",
                user_id="admin-login",
                name="Mine",
                asset_type="text",
                storage_path="/tmp/test",
                created_at=datetime.now(UTC),
                updated_at=datetime.now(UTC),
            )
        )
        await session.commit()

    response = client.post(
        "/api/assets/assign-kb/batch",
        json={
            "assetIds": ["mine-1", "nonexistent", "foreign-asset"],
            "knowledgeBaseId": kb_id,
        },
    )
    assert response.status_code == 200
    data = response.json()
    assert data["assignedCount"] == 1
    assert data["skippedCount"] == 2
    assert set(data["skippedIds"]) == {"nonexistent", "foreign-asset"}


@pytest.mark.asyncio
async def test_assign_assets_kb_batch_unknown_kb(client: TestClient):
    """未知的 KB id 必须返回 404。"""
    response = client.post(
        "/api/assets/assign-kb/batch",
        json={"assetIds": ["a-1"], "knowledgeBaseId": "no-such-kb"},
    )
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_assign_assets_kb_batch_rejects_empty(client: TestClient):
    """空的 asset_ids 必须被拒绝（422）。"""
    response = client.post(
        "/api/assets/assign-kb/batch",
        json={"assetIds": [], "knowledgeBaseId": "kb-x"},
    )
    assert response.status_code == 422


@pytest.mark.parametrize(
    ("model_name", "field", "value"),
    [
        ("KBCreateIn", "name", ""),
        ("KBCreateIn", "name", "x" * 257),
        ("KBCreateIn", "description", "x" * 10001),
        ("KBCreateIn", "embed_model", ""),
        ("KBCreateIn", "embed_model", "x" * 256),
        ("KBUpdateIn", "name", ""),
        ("KBUpdateIn", "name", "x" * 257),
        ("KBUpdateIn", "description", "x" * 10001),
        ("KBUpdateIn", "embed_model", ""),
        ("KBUpdateIn", "embed_model", "x" * 256),
    ],
)
def test_kb_input_length_boundaries(model_name, field, value):
    from pydantic import ValidationError
    from routers import knowledge_bases

    model = getattr(knowledge_bases, model_name)
    payload = {"name": "KB", "embed_model": "bge-m3"}
    payload[field] = value
    with pytest.raises(ValidationError):
        model(**payload)


@pytest.mark.parametrize("model_name", ["KBCreateIn", "KBUpdateIn"])
def test_kb_input_accepts_boundaries(model_name):
    from routers import knowledge_bases

    model = getattr(knowledge_bases, model_name)
    req = model(name="x" * 256, description="x" * 10000, embed_model="x" * 255)
    assert req.name == "x" * 256
    assert req.description == "x" * 10000
    assert req.embed_model == "x" * 255


def test_kb_update_accepts_optional_nulls():
    from routers.knowledge_bases import KBUpdateIn

    req = KBUpdateIn(name=None, description=None, embed_model=None)
    assert req.name is None
    assert req.description is None
    assert req.embed_model is None


@pytest.mark.asyncio
async def test_update_knowledge_base_rejects_invalid_lengths_before_business_logic(client: TestClient):
    """更新字段同样在请求校验阶段拒绝超长内容。"""
    for payload in (
        {"name": "x" * 257},
        {"description": "x" * 10001},
        {"embedModel": "x" * 256},
    ):
        response = client.put("/api/knowledge-bases/nonexistent", json=payload)
        assert response.status_code == 422
