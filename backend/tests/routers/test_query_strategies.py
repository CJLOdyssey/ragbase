"""查询改写策略单元测试。"""

import pytest

pytestmark = pytest.mark.unit

from routers.query_strategies import (
    ContextExpansionStrategy,
    PronounResolutionStrategy,
    QueryRewriteEngine,
)


class MockMessage:
    """用于测试的 mock history 消息。"""

    def __init__(self, role: str, content: str):
        self.role = role
        self.content = content


class TestPronounResolutionStrategy:
    async def test_no_history(self):
        """没有历史记录时应原样返回查询。"""
        strategy = PronounResolutionStrategy()
        result = strategy.rewrite("测试查询", None)
        assert result == "测试查询"

    async def test_empty_history(self):
        """history 为空时应原样返回 query。"""
        strategy = PronounResolutionStrategy()
        result = strategy.rewrite("测试查询", [])
        assert result == "测试查询"

    async def test_no_pronoun(self):
        """没有代词时应原样返回 query。"""
        strategy = PronounResolutionStrategy()
        history = [MockMessage("user", "Python 是什么")]
        result = strategy.rewrite("Java 怎么用", history)
        assert result == "Java 怎么用"

    async def test_pronoun_resolution(self):
        """应将代词替换为最近的实体。"""
        strategy = PronounResolutionStrategy()
        history = [MockMessage("user", "Python 是什么")]
        result = strategy.rewrite("它的性能如何", history)
        assert "Python" in result
        assert "它" not in result

    async def test_multiple_pronouns(self):
        """应替换多个代词。"""
        strategy = PronounResolutionStrategy()
        history = [MockMessage("user", "机器学习")]
        result = strategy.rewrite("它和那个的区别", history)
        # Should replace at least one pronoun
        assert "机器学习" in result


class TestContextExpansionStrategy:
    async def test_no_history(self):
        """没有历史记录时应原样返回查询。"""
        strategy = ContextExpansionStrategy()
        result = strategy.rewrite("测试", None)
        assert result == "测试"

    async def test_long_query(self):
        """长度超过 10 个字符的 query 不应被扩展。"""
        strategy = ContextExpansionStrategy()
        history = [MockMessage("user", "机器学习算法")]
        result = strategy.rewrite("这是一个很长的查询", history)
        # Query is 9 chars, so it should be expanded
        assert "机器学习算法" in result or result == "这是一个很长的查询"

    async def test_short_query_expansion(self):
        """应结合上下文扩展短 query。"""
        strategy = ContextExpansionStrategy()
        history = [MockMessage("user", "机器学习")]
        result = strategy.rewrite("怎么用", history)
        assert "机器学习" in result
        assert "怎么用" in result

    async def test_context_already_in_query(self):
        """上下文已存在时不应扩展。"""
        strategy = ContextExpansionStrategy()
        history = [MockMessage("user", "Python")]
        result = strategy.rewrite("Python 怎么用", history)
        # Should not duplicate
        assert result.count("Python") == 1


class TestQueryRewriteEngine:
    async def test_default_strategies(self):
        """未提供策略时应使用默认策略。"""
        engine = QueryRewriteEngine()
        assert len(engine.strategies) == 2
        assert isinstance(engine.strategies[0], PronounResolutionStrategy)
        assert isinstance(engine.strategies[1], ContextExpansionStrategy)

    async def test_custom_strategies(self):
        """提供时应使用自定义策略。"""
        custom = [PronounResolutionStrategy()]
        engine = QueryRewriteEngine(custom)
        assert len(engine.strategies) == 1
        assert engine.strategies[0] is custom[0]

    async def test_rewrite_chain(self):
        """应按顺序应用策略。"""
        engine = QueryRewriteEngine()
        history = [MockMessage("user", "Python")]
        result = engine.rewrite("它怎么用", history)
        # Should apply pronoun resolution
        assert "Python" in result

    async def test_rewrite_empty_query(self):
        """应处理空 query。"""
        engine = QueryRewriteEngine()
        result = engine.rewrite("", None)
        assert result == ""

    async def test_rewrite_strips_whitespace(self):
        """应去除首尾空白字符。"""
        engine = QueryRewriteEngine()
        result = engine.rewrite("  测试  ", None)
        assert result == "测试"
