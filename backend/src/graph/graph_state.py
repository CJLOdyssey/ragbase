"""ChatState TypedDict 及 LangGraph 对话引擎的共享类型定义。"""

from __future__ import annotations

from typing import Annotated, TypedDict

from langchain_core.messages import BaseMessage
from langgraph.graph.message import add_messages


class ChatState(TypedDict):
    """定义 LangGraph 对话状态 schema 的 TypedDict。"""

    messages: Annotated[list[BaseMessage], add_messages]
    system_prompt: str
    session_context: str
    # True when retrieval returned zero hits — _chat_node injects the
    # deterministic refusal guidance (NO_RAG_HITS_PROMPT) instead of letting
    # the model answer with no knowledge-base context (R1).
    no_rag_hits: bool


__all__ = ["ChatState"]
