"""agent 运行的 mock 回退 —— LLM 不可用时使用预置响应。

通过 ``ENABLE_MOCK_FALLBACK=1`` 启用（见 tasks/registry.py）。
"""

import asyncio
import os
from dataclasses import dataclass

from streaming.emitter import StreamEmitter

ENABLE = os.environ.get("ENABLE_MOCK_FALLBACK", "0") == "1"

_MESSAGES = [
    "正在分析需求...",
    "根据分析，这是一个标准的软件开发需求。",
    "建议采用模块化设计，优先实现核心功能。",
    "需求分析完成。",
]


@dataclass
class MockOutput:
    """模拟的 pipeline 输出 —— 镜像真实 graph 结果的结构。"""

    response: str = ""
    status: str = "converged"
    approved: bool = False


async def run_mock(requirement: str, run_id: str, session_id: str | None) -> MockOutput:
    """使用预置响应消息运行 mock agent pipeline。

    ``session_id`` 是共享 runner 契约的一部分（为与
    tasks/pipeline_utils.py 直接兼容而保留），但 mock 不需要它。
    """
    emitter = StreamEmitter(run_id)
    messages = [f"收到需求：{requirement[:100]}", *_MESSAGES]
    for msg in messages:
        await emitter.emit_message("Agent", msg)
        await asyncio.sleep(0.5)

    return MockOutput(response="\n".join(messages), approved=True)
