"""Graph 层异常定义。

集中放在独立模块里，避免 ``graph.nodes`` / ``tasks.agent_pipeline``
互相导入造成的循环依赖。
"""

from __future__ import annotations


class EmptyCompletionError(RuntimeError):
    """模型本次调用没有产出任何正文。

    典型成因：推理型模型把 ``max_tokens`` 预算全部用在 reasoning/thinking
    上（``finish_reason == "length"``），正文一个字都没吐。此时若照常
    标记 ``converged``，前端会出现「提问后没有回答」的空结果，因此必须
    显式失败并给出可操作的提示。
    """

    def __init__(self, finish_reason: str | None, thinking_chars: int) -> None:
        super().__init__(
            f"empty completion (finish_reason={finish_reason}, thinking={thinking_chars} chars)"
        )
        self.finish_reason = finish_reason
        self.thinking_chars = thinking_chars
