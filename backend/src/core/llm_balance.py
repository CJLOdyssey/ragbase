"""LLM 计费/配额错误检测 —— 由 graph 引擎和 task pipeline 共用。

``graph/helpers._is_balance_error``（流式调用返回的 HTTP 错误体）和
``tasks/pipeline_utils._is_balance_error``（抛出的异常）此前
各自重复维护关键字列表；本模块是唯一依据。
"""

from __future__ import annotations

# Balance/quota error keywords used to detect API billing failures. Providers
# (DeepSeek/SiliconFlow/OpenAI) return varying phrasing; keep the match
# substring-based and case-insensitive so 402/余额不足/insufficient_quota etc.
# all surface a "balance" signal to the frontend.
BALANCE_ERROR_KEYWORDS = [
    "insufficient_quota",
    "insufficient_balance",
    "insufficient balance",
    "余额不足",
    "billing limit",
    "quota exceeded",
    "payment required",
    "account balance",
    "402",
]


def is_balance_error(text: str) -> bool:
    """当 ``text`` 提及模型余额/配额不足时返回 True。

    Args:
        text: 错误响应体或异常消息（不区分大小写匹配）。
    """
    lowered = text.lower()
    return any(kw in lowered for kw in BALANCE_ERROR_KEYWORDS)
