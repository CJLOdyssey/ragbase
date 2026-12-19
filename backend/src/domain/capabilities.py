"""密钥能力枚举 —— 5 类模型能力的唯一依据。

模型能力分 5 类：llm / embedding / rerank / speech2text / tts。
"""

CAPABILITIES: tuple[str, ...] = (
    "llm",
    "embedding",
    "rerank",
    "speech2text",
    "tts",
)

VALID = frozenset(CAPABILITIES)


def validate_capabilities(caps: list[str]) -> str | None:
    """对未知能力返回错误信息，否则返回 None。"""
    for c in caps:
        if c not in VALID:
            return f"未知能力: {c}"
    return None
