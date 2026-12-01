"""用于解耦 agent graph 引擎的抽象 Protocol 接口。

这些协议定义了 ``graph.py``（SingleAgentGraph）依赖的契约，
使测试和替代实现可以用 ``llm_stream.py`` 中的具体类
来替换。
"""
from __future__ import annotations

from collections.abc import Callable
from typing import Any, Protocol, runtime_checkable


@runtime_checkable
class StreamResponseHandler(Protocol):
    """LLM 流式响应解析器的契约。

    ``stream_llm_response`` 的结构化子类型。
    """

    async def __call__(
        self,
        url: str,
        headers: dict[str, str],
        body: dict[str, Any],
        stream_cb: Callable[..., Any] | None,
        tool_definitions: list[dict[str, Any]],
    ) -> tuple[list[str], list[str], dict[int, dict[str, Any]], str | None, dict[str, Any]]: ...


__all__ = ["StreamResponseHandler"]
