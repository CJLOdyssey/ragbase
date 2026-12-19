"""LLM 请求构建 —— 消息转换 + HTTP 请求体组装。"""

from typing import Any

from core.infra.logging_config import get_logger
from domain.ssrf import validate_public_url
from langchain_core.messages import AIMessage, BaseMessage, HumanMessage, SystemMessage

logger = get_logger(__name__)


def convert_messages_to_api(messages: list[BaseMessage]) -> list[dict[str, Any]]:
    """将 LangChain BaseMessage 列表转换为 OpenAI API 的消息字典。"""
    api_messages = []
    for msg in messages:
        if isinstance(msg, SystemMessage):
            api_messages.append({"role": "system", "content": msg.content})
        elif isinstance(msg, HumanMessage):
            api_messages.append({"role": "user", "content": msg.content})
        elif isinstance(msg, AIMessage):
            api_messages.append({"role": "assistant", "content": msg.content})
    return api_messages


def build_llm_request_body(
    api_messages: list[dict[str, Any]],
    *,
    model: str,
    api_key: str,
    base_url: str | None = None,
    temperature: float = 0.7,
    max_tokens: int = 16384,
    enable_thinking: bool = True,
) -> tuple[str, dict[str, str], dict[str, Any]]:
    """为 LLM 聊天补全构建 HTTP 请求 URL、请求头和 JSON 请求体。

    ``enable_thinking=False`` 用于「思考占满输出预算导致正文为空」时的
    降级重试：关闭 reasoning，让模型直接产出正文。

    返回 ``(url, headers, body)``。
    """
    url = f"{(base_url or 'https://api.deepseek.com').rstrip('/')}/chat/completions"
    # SSRF guard: custom base_url is user-influenced — must be public.
    validate_public_url(url)
    headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}

    body: dict[str, Any] = {
        "model": model,
        "messages": api_messages,
        "stream": True,
        "stream_options": {"include_usage": True},
        "temperature": temperature,
        "max_tokens": max_tokens,
    }

    is_deepseek = "deepseek" in (base_url or "").lower() or "deepseek" in model.lower()
    if is_deepseek:
        # 显式下发 enabled/disabled：仅「不传字段」时服务端仍会默认开启思考，
        # 降级重试就起不到作用（实测仍返回 reasoning_content）。
        body["thinking"] = {"type": "enabled" if enable_thinking else "disabled"}

    logger.info(
        "LLM request | model=%s | msgs=%d | thinking=%s",
        model, len(api_messages), "thinking" in body,
    )

    return url, headers, body
