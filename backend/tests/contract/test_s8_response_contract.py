"""S8 本地 OpenAPI 契约：sessions/prompts 响应必须声明 JSON schema。"""

import pytest

pytestmark = pytest.mark.unit


def _resolve(schema, document):
    """展开本契约使用的顶层 $ref，保留其余 OpenAPI 原样断言。"""
    if "$ref" in schema:
        ref = schema["$ref"]
        assert ref.startswith("#/components/schemas/")
        return document["components"]["schemas"][ref.rsplit("/", 1)[-1]]
    return schema


def _response_schema(document, path, method, status="200", media_type="application/json"):
    operation = document["paths"][path][method]
    response = operation["responses"][status]
    assert media_type in response["content"], f"{method.upper()} {path} 缺少 {media_type} schema"
    return _resolve(response["content"][media_type]["schema"], document)


@pytest.mark.parametrize(
    ("path", "method", "model_name", "properties"),
    [
        (
            "/api/sessions",
            "post",
            "SessionCreateOut",
            {"id", "title", "created_at", "updated_at"},
        ),
        (
            "/api/sessions/{session_id}",
            "put",
            "SessionUpdateOut",
            {"id", "title", "status"},
        ),
        (
            "/api/sessions/{session_id}/pin",
            "put",
            "SessionPinOut",
            {"id", "is_pinned", "status"},
        ),
        (
            "/api/sessions/{session_id}/knowledge-bases",
            "put",
            "SessionKnowledgeBasesOut",
            {"id", "knowledge_base_ids", "status"},
        ),
        (
            "/api/sessions/{session_id}",
            "delete",
            "SessionDeleteOut",
            {"status"},
        ),
        (
            "/api/memories/{memory_id}",
            "delete",
            "SessionDeleteOut",
            {"status"},
        ),
        (
            "/api/prompts/categories",
            "get",
            None,
            {"value", "label"},
        ),
        (
            "/api/prompts",
            "get",
            "PromptOut",
            {
                "id", "name", "description", "category", "content", "model",
                "status", "version", "created_at", "updated_at",
            },
        ),
        (
            "/api/prompts",
            "post",
            "PromptOut",
            {
                "id", "name", "description", "category", "content", "model",
                "status", "version", "created_at", "updated_at",
            },
        ),
        (
            "/api/prompts/{prompt_id}",
            "put",
            "PromptOut",
            {
                "id", "name", "description", "category", "content", "model",
                "status", "version", "created_at", "updated_at",
            },
        ),
    ],
)
async def test_s8_operations_declare_response_schemas(test_client, path, method, model_name, properties):
    document = (await test_client.get("/openapi.json")).json()
    success_status = "201" if method == "post" else "200"
    schema = _response_schema(document, path, method, status=success_status)

    if path == "/api/prompts/categories" or (path == "/api/prompts" and method == "get"):
        assert schema["type"] == "array"
        schema = _resolve(schema["items"], document)

    assert schema["type"] == "object"
    assert set(schema["properties"]) == properties
    assert set(schema["required"]) == properties
    if model_name is not None:
        assert schema["title"] == model_name


async def test_monitoring_operations_declare_object_response_schemas(test_client):
    document = (await test_client.get("/openapi.json")).json()
    paths = (
        "/api/monitoring/summary",
        "/api/monitoring/health-score/history",
        "/api/monitoring/timeseries",
        "/api/monitoring/root-causes",
        "/api/monitoring/top-queries",
        "/api/monitoring/latency-heatmap",
        "/api/monitoring/latency-scatter",
    )
    for path in paths:
        schema = _response_schema(document, path, "get")
        assert schema["type"] == "object"


async def test_session_memory_list_and_export_declare_schemas(test_client):
    document = (await test_client.get("/openapi.json")).json()
    memory_properties = {"id", "agent_role", "content_type", "summary", "details", "created_at"}

    list_schema = _response_schema(document, "/api/sessions/{session_id}/memories", "get")
    assert list_schema["type"] == "array"
    memory_schema = _resolve(list_schema["items"], document)
    assert set(memory_schema["properties"]) == memory_properties
    assert set(memory_schema["required"]) == memory_properties

    export_schema = _response_schema(document, "/api/sessions/{session_id}/memories/export", "get")
    json_schema, markdown_schema = export_schema["anyOf"]
    assert json_schema["type"] == "array"
    assert set(_resolve(json_schema["items"], document)["properties"]) == memory_properties
    assert markdown_schema == {"type": "string"}
    assert _response_schema(
        document,
        "/api/sessions/{session_id}/memories/export",
        "get",
        media_type="text/markdown",
    ) == {"type": "string"}


async def test_prompt_delete_remains_204_without_response_model(test_client):
    document = (await test_client.get("/openapi.json")).json()
    operation = document["paths"]["/api/prompts/{prompt_id}"]["delete"]
    assert "204" in operation["responses"]
    assert "content" not in operation["responses"]["204"]
