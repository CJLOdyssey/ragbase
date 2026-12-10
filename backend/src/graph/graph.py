"""基于 LangGraph 的单 Agent 引擎，支持 DeepSeek thinking。

架构：
  START -> agent -> [has tool_calls?] --yes--> tools -> agent
                    `-- no ---> END
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any, cast

from langchain_core.messages import HumanMessage
from langchain_core.runnables.config import RunnableConfig
from langchain_openai import ChatOpenAI
from langgraph.checkpoint.base import BaseCheckpointSaver
from langgraph.graph import END, StateGraph
from langgraph.graph.state import CompiledStateGraph

from graph.graph_state import AgentState
from graph.nodes import GraphNodesMixin


class SingleAgentGraph(GraphNodesMixin):
    """构建并运行带 DeepSeek thinking 支持的 ReAct agent graph。"""

    def __init__(
        self,
        model: str,
        api_key: str,
        base_url: str | None = None,
        temperature: float = 0.7,
        max_tokens: int = 16384,
        checkpointer: BaseCheckpointSaver[Any] | None = None,
        model_settings: dict[str, Any] | None = None,
    ):
        """用 LLM 和 checkpointer 初始化 ReAct agent graph。"""
        self.model = model
        self.api_key = api_key
        self.base_url = base_url
        params = (model_settings or {}).get("params") or {}
        self.model_params = params

        def _as_float(key: str, default: float) -> float:
            try:
                return float(params.get(key, default))
            except (TypeError, ValueError):
                return default

        def _as_int(key: str, default: int) -> int:
            try:
                return int(float(params.get(key, default)))
            except (TypeError, ValueError):
                return default

        # 模型级参数优先生效；非法值回退到调用方默认。
        temperature = _as_float("temperature", temperature)
        max_tokens = _as_int("max_tokens", max_tokens)
        timeout = _as_float("timeout", 60.0)
        max_retries = _as_int("retry", 2)
        self.temperature = temperature
        self.max_tokens = max_tokens
        self._run_id = None
        self._last_usage: dict[str, Any] = {}
        # 最近一次 LLM 调用的 finish_reason —— 供流水线判断回答是否被输出上限截断
        self._last_finish_reason: str | None = None

        llm_kwargs: dict[str, Any] = {
            "model": model,
            "api_key": api_key,
            "temperature": temperature,
            "max_tokens": max_tokens,
            "timeout": timeout,
            "max_retries": max_retries,
        }
        if base_url:
            llm_kwargs["base_url"] = base_url
        self.llm = ChatOpenAI(**llm_kwargs)

        self._tool_definitions: list[dict[str, Any]] = []
        if checkpointer is not None:
            self.checkpointer = checkpointer
        else:
            from checkpoint import create_checkpointer
            self.checkpointer = create_checkpointer()
        self._graph = self._build_graph()

        self._stream_cb: Callable[..., Any] | None = None

    def _build_graph(self) -> CompiledStateGraph[Any]:
        """构建 LangGraph StateGraph。"""
        builder = StateGraph(AgentState)
        builder.add_node("agent", self._agent_node)
        builder.add_node("tools", self._tools_node)
        builder.set_entry_point("agent")
        builder.add_conditional_edges("agent", self._should_continue, {"tools": "tools", END: END})
        builder.add_edge("tools", "agent")
        return builder.compile(checkpointer=self.checkpointer)

    # ── Public API ─────────────────────────────────────────────

    def set_stream_callback(self, cb: Callable[..., Any]) -> None:
        """设置流式事件回调。"""
        self._stream_cb = cb

    @property
    def graph(self) -> CompiledStateGraph[Any]:
        """返回编译后的 LangGraph 状态图。"""
        return self._graph

    async def run(
        self,
        requirement: str,
        system_prompt: str = "",
        session_context: str = "",
        chat_history: list[Any] | None = None,
        thread_id: str = "",
        run_id: str = "",
        no_rag_hits: bool = False,
    ) -> dict[str, Any]:
        """用给定需求运行 agent graph 并返回结果。"""
        config = cast(
            RunnableConfig,
            {
                "configurable": {"thread_id": thread_id or run_id or str(id(self))},
                "recursion_limit": 100,
            },
        )
        initial_messages = list(chat_history) if chat_history else []
        initial_messages.append(HumanMessage(content=requirement))
        result = await self._graph.ainvoke(
            {
                "messages": initial_messages,
                "system_prompt": system_prompt,
                "session_context": session_context,
                "no_rag_hits": no_rag_hits,
            },
            config,
        )
        usage = self._last_usage or {}
        return {
            "messages": result.get("messages", []),
            "input_tokens": usage.get("input_tokens", 0),
            "output_tokens": usage.get("output_tokens", 0),
            "model": self.model,
        }
