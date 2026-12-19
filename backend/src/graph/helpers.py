"""Graph 辅助函数 —— 上下文防护模板加载、余额检测。"""

import contextlib
from typing import Any

from core.llm_balance import is_balance_error

# Identifier of the DB-stored context guard prompt (prompts table, editable +
# versioned via the prompts API — prompt text is NEVER hardcoded in code).
# Template holds a {context} placeholder; rendered around sanitized
# retrieval/attachment text at the injection boundary (OWASP LLM01).
CONTEXT_GUARD_PROMPT = "rag_context_guard"

# Deterministic refusal guidance injected ONLY when retrieval returned zero
# hits (no_rag_hits). Conditioned injection matters: the earlier
# unconditional "如上下文不足请说明" phrasing made the model conservative
# even WITH context (answer_relevancy 0.253 regression) — never inject this
# unless the pipeline has proof there is no knowledge-base context.
NO_RAG_HITS_PROMPT = (
    "【知识库检索结果】本次检索在知识库中未命中任何相关内容。"
    "若用户的问题需要知识库/文档内容才能回答，你必须明确说明无法基于知识库回答，"
    "不得编造或猜测来源；若为通用知识、闲聊或无需检索即可回答的问题，正常回答。"
)

# Balance/quota error detection lives in core.llm_balance (shared with the
# task pipeline); this alias keeps the graph's call site unchanged.
_EMPTY_ERROR = ""


def _is_balance_error(error_body: str) -> bool:
    """检查 API 错误响应体是否表示余额/配额不足。"""
    return is_balance_error(error_body or _EMPTY_ERROR)


async def _load_context_guard_template() -> str | None:
    """从 prompts 表读取生效的上下文防护模板。"""
    from core.infra.database import get_session_factory
    from orm.prompt_db import PromptDB
    from sqlalchemy import select

    try:
        async with get_session_factory()() as session:
            result = await session.execute(
                select(PromptDB.content).where(
                    PromptDB.name == CONTEXT_GUARD_PROMPT,
                    PromptDB.status == "active",
                )
            )
            return result.scalar_one_or_none()
    except Exception:
        return None


async def _emit_balance_warning(stream_cb: Any) -> None:
    """通过流式回调向前端发送余额警告事件。"""
    if hasattr(stream_cb, "emit_balance_warning"):
        await stream_cb.emit_balance_warning(
            "模型余额不足，请检查 API Key 配置并确保账户有足够额度"
        )
    else:
        # Fallback: emit as thinking event
        with contextlib.suppress(Exception):
            await stream_cb({
                "event": "on_custom_thinking",
                "data": {"content": "[warning] API 余额不足，请检查 API Key 配置"},
            })
