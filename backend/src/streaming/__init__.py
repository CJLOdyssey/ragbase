"""流式处理 —— LLM SSE 解析以及按 run 向 Redis + 数据库发射事件。

精选重新导出的公开流式 API。使用方可以从此处导入，
也可以直接从定义模块导入（例如 ``from streaming import
StreamEmitter`` 或 ``from streaming.emitter import StreamEmitter``）。
"""

from streaming.chat_completion import (
    ChatCompletionResult,
    EmptyCompletionError,
    generate_chat_completion,
)
from streaming.emitter import StreamEmitter
from streaming.llm_stream import (
    build_llm_request_body,
    convert_messages_to_api,
    stream_llm_response,
)
from streaming.request_builder import ChatMessage
from streaming.splitters import ReasoningSplitter, ThinkTagSplitter

__all__ = [
    "ChatCompletionResult",
    "ChatMessage",
    "EmptyCompletionError",
    "ReasoningSplitter",
    "StreamEmitter",
    "ThinkTagSplitter",
    "build_llm_request_body",
    "convert_messages_to_api",
    "generate_chat_completion",
    "stream_llm_response",
]
