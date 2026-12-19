"""LLM 计费/配额错误检测 —— 流式补全与任务流水线共用。"""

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
