"""Provider-aware continuation request builder — "继续生成" 三档分流.

Routes the continuation by API base capability:

- DeepSeek official (api.deepseek.com): Chat Prefix Completion (Beta)
  ``/beta/chat/completions`` + ``prefix: true`` + ``reasoning_content`` prefix.
- Kimi (api.moonshot.cn, kimi-k2*): Partial Mode — assistant message with
  ``partial: true`` (+ ``thinking.keep: "all"`` to carry reasoning back).
- Other OpenAI-compatible providers (SiliconFlow, …): plain context
  continuation via a standardized prompt template.

All three tiers receive the SAME normalized context — original question,
interrupted answer draft, interrupted reasoning draft — the difference is
only the transport mechanism (prefix / partial / prompt template).

Pure functions — no I/O, trivially unit-testable.
"""

from dataclasses import dataclass
from typing import Any

DEEPSEEK_OFFICIAL_HOST = "api.deepseek.com"
MOONSHOT_HOST = "api.moonshot.cn"
DEFAULT_API_BASE = f"https://{DEEPSEEK_OFFICIAL_HOST}"

_MAX_TOKENS = 16384

# ── Standardized continuation context (what the model gets to see) ──────────


@dataclass(frozen=True)
class ContinuationContext:
    """每一层交给模型的标准化输入。

    question — 草稿所回答的原始用户消息。
    draft    — 被打断的回答文本（仅有推理时为空）。
    thinking — 被打断的推理链（无推理时为空）。
    """

    question: str | None = None
    draft: str = ""
    thinking: str | None = None

    @property
    def has_draft(self) -> bool:
        return bool(self.draft.strip())

    @property
    def has_thinking(self) -> bool:
        return bool(self.thinking and self.thinking.strip())


# ── 标准化任务指令（行为矩阵）───────────────────────
# draft 有 → 继续补全回答文本；draft 空 + thinking 有 → 续推思考后出正文。

_CONTINUE_DRAFT_INSTRUCTION = (
    "Continue the following answer draft naturally. "
    "Output ONLY the continuation — no prefix, no analysis, no commentary, no meta-text. "
    "Do not repeat the draft text."
)

_CONTINUE_THINKING_INSTRUCTION = (
    "The answer text was not produced yet; the reasoning was interrupted. "
    "Continue the reasoning from where it stopped, then output the final answer text. "
    "Output ONLY the answer at the end — no meta-text, no repetition of the draft reasoning."
)


def _render_fallback_prompt(ctx: ContinuationContext) -> str:
    """为普通续写型提供商渲染标准化提示词。

    当某部分没有输入时即省略该部分；
    任务指令遵循行为矩阵：存在 draft → 续写文本；
    否则先续写推理，再输出答案。
    """
    parts: list[str] = []
    if ctx.question:
        parts.append(f"<用户问题>\n{ctx.question}")
    if ctx.has_draft:
        parts.append(f"<已生成的回答草稿>\n{ctx.draft}")
    if ctx.has_thinking:
        parts.append(f"<已生成的思考草稿>\n{ctx.thinking}")
    instruction = (
        _CONTINUE_DRAFT_INSTRUCTION
        if ctx.has_draft
        else _CONTINUE_THINKING_INSTRUCTION
    )
    parts.append(f"<任务>\n{instruction}")
    return "\n\n".join(parts)


# ── 请求类型 ────────────────────────────────────────────────────────────


@dataclass(frozen=True)
class CompletionRequest:
    url: str
    headers: dict[str, str]
    body: dict[str, Any]


def build_completion_request(
    ctx: ContinuationContext,
    model: str | None,
    api_base: str | None,
    api_key: str,
) -> CompletionRequest:
    """根据提供商能力路由，构建续写请求 (url, headers, body)。"""
    base = (api_base or DEFAULT_API_BASE).rstrip("/")
    effective_model = model or ""
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    model_lower = effective_model.lower()

    if DEEPSEEK_OFFICIAL_HOST in base and ctx.has_thinking:
        return _deepseek_prefix_request(base, effective_model, ctx, headers)
    if MOONSHOT_HOST in base and ctx.has_thinking and "kimi-k2" in model_lower:
        return _kimi_partial_request(base, effective_model, ctx, headers)
    return _plain_continuation_request(base, effective_model, ctx, headers)


def _deepseek_prefix_request(
    base: str,
    model: str,
    ctx: ContinuationContext,
    headers: dict[str, str],
) -> CompletionRequest:
    """DeepSeek 官方 Chat Prefix Completion（Beta）。

    官方约定：最后一条消息必须是 ``assistant``，带有 ``prefix: True``，
    且其 ``content`` 为已生成的前缀；
    用户消息携带原始问题。推理链通过 ``reasoning_content`` 回传，
    以实现思考模型的无缝续写。
    """
    # rstrip would strip a *character set* (mangling bases ending in b/e/t/a);
    # removesuffix removes exactly the "/beta" marker.
    clean_base = base.removesuffix("/beta")
    body: dict[str, Any] = {
        "model": model,
        "messages": [
            {"role": "user", "content": ctx.question or "请继续完成下面的回答"},
            {
                "role": "assistant",
                "content": ctx.draft,
                "reasoning_content": ctx.thinking,
                "prefix": True,
            },
        ],
        "stream": True,
        "max_tokens": _MAX_TOKENS,
    }
    if "deepseek" in model.lower():
        body["thinking"] = {"type": "enabled"}
    return CompletionRequest(
        url=f"{clean_base}/beta/chat/completions",
        headers=headers,
        body=body,
    )


def _kimi_partial_request(
    base: str,
    model: str,
    ctx: ContinuationContext,
    headers: dict[str, str],
) -> CompletionRequest:
    """Kimi Partial Mode（预填充）：assistant 预填充 + 保留思考过程。

    draft 非空时，模型从预填充内容继续生成；draft 为空时
    （仅推理被打断），跳过预填充，由构建到一半的推理链
    驱动最终答案。
    """
    assistant: dict[str, Any] = {
        "role": "assistant",
        "content": ctx.draft,
        "partial": ctx.has_draft,
        "reasoning_content": ctx.thinking,
    }
    user_prompt = (
        "请自然续写以下内容：" if ctx.has_draft else "基于以下思考过程，直接输出最终回答正文："
    )
    body: dict[str, Any] = {
        "model": model,
        "messages": [
            {"role": "user", "content": ctx.question or user_prompt},
            assistant,
        ],
        "stream": True,
        "max_tokens": _MAX_TOKENS,
    }
    if "kimi-k2" in model.lower():
        body["thinking"] = {"type": "enabled", "keep": "all"}
    return CompletionRequest(
        url=f"{base}/chat/completions",
        headers=headers,
        body=body,
    )


def _plain_continuation_request(
    base: str,
    model: str,
    ctx: ContinuationContext,
    headers: dict[str, str],
) -> CompletionRequest:
    """通用回退方案：标准化提示词，不依赖原生前缀机制。

    - draft 在回答中途被打断：续写文本，并禁用思考，
      以免续写的 run 产生新的推理链，
      覆盖前端消息中已有的 thinking。
    - draft 在推理中途被打断：保持思考 ENABLED，
      使推理链从断点继续流式输出（前端无缝衔接），
      随后再生成答案文本。
    """
    body: dict[str, Any] = {
        "model": model,
        "messages": [{"role": "user", "content": _render_fallback_prompt(ctx)}],
        "stream": True,
        "max_tokens": _MAX_TOKENS,
    }
    if "siliconflow.cn" in base:
        body["enable_thinking"] = not ctx.has_draft
    else:
        body["thinking"] = {"type": "enabled" if not ctx.has_draft else "disabled"}
    return CompletionRequest(
        url=f"{base}/chat/completions",
        headers=headers,
        body=body,
    )
