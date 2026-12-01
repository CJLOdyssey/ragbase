"""查询改写策略 —— 使用策略模式实现的可扩展改写规则。"""

import re
from abc import ABC, abstractmethod
from collections.abc import Sequence
from typing import Protocol

from core.infra.logging_config import get_logger

logger = get_logger(__name__)


class HistoryMessage(Protocol):
    """历史消息的 Protocol 定义，用于避免循环导入。

    用只读属性声明，允许实现方（如接口层的模型）把 role 收窄为字面量类型。
    """

    @property
    def role(self) -> str: ...

    @property
    def content(self) -> str: ...


class RewriteStrategy(ABC):
    """查询改写策略的抽象基类。

    遵循开闭原则：新增策略无需修改现有代码。
    """

    @abstractmethod
    def rewrite(self, query: str, history: Sequence[HistoryMessage] | None) -> str:
        """基于对话历史改写查询。

        Args:
            query: 待改写的原始查询
            history: 对话历史消息

        Returns:
            改写后的查询
        """
        pass


class PronounResolutionStrategy(RewriteStrategy):
    """Resolves pronouns by replacing them with the most recent entity from history.

    Example:
        Query: "它的性能如何？"
        History: ["这个项目的架构是什么？"]
        Result: "这个项目的性能如何？"
    """

    _PRONOUNS = re.compile(r"(他|她|它|这个|那个|这些|那一个|这一个)")

    def _extract_last_entity(self, history: Sequence[HistoryMessage]) -> str | None:
        """从最近 2-3 条消息中提取最新的实体。"""
        recent = history[-3:] if len(history) >= 3 else history
        for msg in reversed(recent):
            if msg.role == "user" and msg.content.strip():
                content = msg.content.strip()
                if len(content) < 50:
                    return content
                words = content.split()
                if words:
                    return " ".join(words[:5])
        return None

    def rewrite(self, query: str, history: Sequence[HistoryMessage] | None) -> str:
        if not history:
            return query

        if self._PRONOUNS.search(query):
            entity = self._extract_last_entity(history)
            if entity:
                rewritten = self._PRONOUNS.sub(entity, query)
                logger.debug("PronounResolution: %s -> %s", query, rewritten)
                return rewritten

        return query


class ContextExpansionStrategy(RewriteStrategy):
    """Expands short queries by prepending context keywords from history.

    Example:
        Query: "性能如何？"
        History: ["这个项目的架构是什么？"]
        Result: "这个项目 性能如何？"
    """

    def _extract_context_keywords(self, history: Sequence[HistoryMessage]) -> str | None:
        """从最后一条用户消息中提取上下文关键词。"""
        for msg in reversed(history):
            if msg.role == "user" and msg.content.strip():
                content = msg.content.strip()
                if len(content) < 30:
                    return content
                words = content.split()
                keywords = [w for w in words if len(w) > 1][:3]
                return " ".join(keywords) if keywords else None
        return None

    def rewrite(self, query: str, history: Sequence[HistoryMessage] | None) -> str:
        if not history or len(query) >= 10:
            return query

        context = self._extract_context_keywords(history)
        if context and context not in query:
            rewritten = f"{context} {query}"
            logger.debug("ContextExpansion: %s -> %s", query, rewritten)
            return rewritten

        return query


class QueryRewriteEngine:
    """编排多个改写策略。

    遵循依赖倒置原则：依赖于抽象的 RewriteStrategy，
    而非具体实现。
    """

    def __init__(self, strategies: list[RewriteStrategy] | None = None):
        """用策略列表进行初始化。

        Args:
            strategies: 按顺序应用的改写策略列表。
                       为 None 时使用默认策略。
        """
        if strategies is None:
            # Default strategies in order of application
            self.strategies = [
                PronounResolutionStrategy(),
                ContextExpansionStrategy(),
            ]
        else:
            self.strategies = strategies

    def rewrite(self, query: str, history: Sequence[HistoryMessage] | None) -> str:
        """依次应用所有策略。

        Args:
            query: 原始查询
            history: 对话历史

        Returns:
            最终改写后的查询
        """
        result = query
        for strategy in self.strategies:
            result = strategy.rewrite(result, history)
        return result.strip()


# Global engine instance with default strategies
_default_engine = QueryRewriteEngine()


def rewrite_query(query: str, history: Sequence[HistoryMessage] | None) -> str:
    """使用默认引擎的便捷函数。

    用于保持与现有代码的向后兼容。
    """
    return _default_engine.rewrite(query, history)
