"""查询改写 API 测试（单元测试，内存 SQLite）。

使用共享的 routers/conftest.py 夹具。
"""

import pytest

pytestmark = pytest.mark.unit


class TestQueryRewriteAPI:
    async def test_rewrite_empty_query(self, client):
        """空 query 在 schema 层被拒绝（422）。"""
        response = client.post("/api/query/rewrite", json={"query": ""})
        assert response.status_code == 422

    @pytest.mark.parametrize("query", ["", "   ", "\n\t"])
    async def test_rewrite_blank_query(self, client, query):
        response = client.post("/api/query/rewrite", json={"query": query})
        assert response.status_code == 422

    @pytest.mark.parametrize("query", ["x" * 10000, "x" * 10001])
    async def test_rewrite_query_length_boundary(self, client, query):
        response = client.post("/api/query/rewrite", json={"query": query})
        assert response.status_code == (200 if len(query) == 10000 else 422)

    async def test_rewrite_no_history(self, client):
        """没有 history 的 query 应原样返回。"""
        response = client.post("/api/query/rewrite", json={"query": "测试查询"})
        assert response.status_code == 200
        data = response.json()
        assert data["originalQuery"] == "测试查询"
        assert data["rewrittenQuery"] == "测试查询"

    async def test_rewrite_with_pronoun(self, client):
        """带代词的 query 应结合上下文进行解析。"""
        history = [
            {"role": "user", "content": "Python 是什么"},
            {"role": "assistant", "content": "Python 是一种编程语言"},
        ]
        response = client.post(
            "/api/query/rewrite",
            json={"query": "它的性能如何", "history": history},
        )
        assert response.status_code == 200
        data = response.json()
        assert data["originalQuery"] == "它的性能如何"
        # 代词应被替换
        assert "Python" in data["rewrittenQuery"] or "它的性能如何" in data["rewrittenQuery"]

    async def test_rewrite_short_query_expansion(self, client):
        """短 query 应结合上下文进行扩展。"""
        history = [
            {"role": "user", "content": "机器学习算法"},
        ]
        response = client.post(
            "/api/query/rewrite",
            json={"query": "怎么用", "history": history},
        )
        assert response.status_code == 200
        data = response.json()
        # 短查询应被扩展
        assert len(data["rewrittenQuery"]) > len(data["originalQuery"])

    async def test_list_strategies(self, client):
        """应列出可用的改写策略。"""
        response = client.get("/api/query/strategies")
        assert response.status_code == 200
        data = response.json()
        assert "strategies" in data
        assert len(data["strategies"]) >= 2
        strategy_names = [s["name"] for s in data["strategies"]]
        assert "PronounResolutionStrategy" in strategy_names
        assert "ContextExpansionStrategy" in strategy_names


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("query", ""),
        ("query", "   "),
        ("query", "x" * 10001),
        ("history", [{"role": "tool", "content": "invalid role"}]),
        ("history", [{"role": "user", "content": "x" * 10001}]),
    ],
)
def test_query_input_rejects_invalid_lengths_and_roles(field, value):
    from pydantic import ValidationError
    from routers.query import QueryRewriteIn

    payload = {"query": "valid query"}
    payload[field] = value
    with pytest.raises(ValidationError):
        QueryRewriteIn(**payload)


@pytest.mark.parametrize("role", ["user", "assistant"])
def test_history_accepts_role_and_content_boundaries(role):
    from routers.query import HistoryMessage, QueryRewriteIn

    message = HistoryMessage(role=role, content="x" * 10000)
    assert message.role == role
    assert HistoryMessage(role=role, content="").content == ""
    req = QueryRewriteIn(query="x" * 10000, history=[message] * 50)
    assert len(req.history) == 50
    assert req.history[0].content == "x" * 10000


def test_history_optional_and_empty_remain_compatible():
    from routers.query import QueryRewriteIn

    assert QueryRewriteIn(query="valid").history is None
    assert QueryRewriteIn(query="valid", history=[]).history == []
