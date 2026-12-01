"""提示词上下文的字符预算。

三块上下文（知识库分块、会话记忆、附件全文）各自按块裁剪，
再按总预算拼接，避免拼出超过模型窗口的提示词。
字符数按约 1.5 字符/token 估算，默认值按 8k 窗口留出余量。
"""

from core.env import env_int

# 知识库上下文
CONTEXT_TOTAL_CHARS = env_int("CONTEXT_TOTAL_CHARS", 12000)
CONTEXT_BLOCK_CHARS = env_int("CONTEXT_BLOCK_CHARS", 3000)
# 附件上下文单独预算，避免把知识库挤没
ATTACHMENT_TOTAL_CHARS = env_int("ATTACHMENT_TOTAL_CHARS", 20000)
ATTACHMENT_BLOCK_CHARS = env_int("ATTACHMENT_BLOCK_CHARS", 8000)
# 会话记忆摘要
MEMORY_TOTAL_CHARS = env_int("MEMORY_TOTAL_CHARS", 4000)

TRUNCATED_MARK = "…（已截断）"


def clip_text(text: str, limit: int) -> str:
    """超过上限时截断并加标记，短文本原样返回。"""
    if limit <= 0 or len(text) <= limit:
        return text
    return text[:limit] + TRUNCATED_MARK


def join_within_budget(
    blocks: list[str],
    total_limit: int,
    block_limit: int | None = None,
    separator: str = "\n\n",
) -> tuple[str, int]:
    """按顺序拼接，超出总预算的块整块丢弃。

    返回（拼接结果，被丢弃的块数）。块内部先按 ``block_limit`` 截断，
    因此单块超长不会吃掉整份预算。
    """
    if not blocks:
        return "", 0

    kept: list[str] = []
    used = 0
    dropped = 0
    sep_len = len(separator)

    for block in blocks:
        piece = clip_text(block, block_limit) if block_limit else block
        cost = len(piece) + (sep_len if kept else 0)
        if total_limit > 0 and used + cost > total_limit:
            dropped += 1
            continue
        kept.append(piece)
        used += cost

    return separator.join(kept), dropped
