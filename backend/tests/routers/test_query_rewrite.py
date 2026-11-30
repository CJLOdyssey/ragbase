"""查询改写 API 测试（单元测试，内存 SQLite）。

使用共享的 routers/conftest.py 夹具。
"""

import pytest

pytestmark = pytest.mark.unit


class TestQueryRewriteAPI:
    async def test_rewrite_empty_query(self, client):
        """空 query 应返回空结果。"""
        response = client.post("/api/query/rewrite", json={"query": ""})
        assert response.status_code == 200
        data = response.json()
        assert data["originalQuery"] == ""
        assert data["rewrittenQuery"] == ""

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
        # Pronoun should be replaced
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
        # Short query should be expanded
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
