"""密钥能力枚举 —— 5 类模型能力 + Tool 插件类别的唯一依据。

对齐 Dify 的 5 类模型：llm / text-embedding / rerank / speech2text / tts，
另保留 Tool（Dify 插件类别）用于搜索类供应商；图像生成与内容审核
类别已移除，不再作为可配置模型用途。
"""

CAPABILITIES: tuple[str, ...] = (
    "llm",
    "embedding",
    "rerank",
    "speech2text",
    "tts",
    "tool",
)

VALID = frozenset(CAPABILITIES)


def validate_capabilities(caps: list[str]) -> str | None:
    """对未知能力返回错误信息，否则返回 None。"""
    for c in caps:
        if c not in VALID:
            return f"未知能力: {c}"
    return None
