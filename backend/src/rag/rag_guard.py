"""索引前文档防护——OWASP LLM08（向量与嵌入弱点）。

拒绝绝不能进入向量库的文本：零宽/控制字符（隐藏文本夹带）以及高精度提示注入标记。
精度优先于召回：合法文档绝不能被拦截，因此标记列表刻意保持精简并人工挑选
（仅经典注入短语——不包括 "system prompt" 这类在合法指南中也会出现的裸词）。
完整的 OWASP 控制集为：索引前校验、仅摄取可信来源；本模块实现内容这一半，
ALLOWED_INDEX_SOURCES 实现来源白名单另一半。
"""

import re
from typing import Any

# Zero-width / bidi override / control chars that carry no visible glyph —
# the classic hidden-text smuggling vector (white-on-white text, invisible
# instructions). C0 controls except \n \r \t, C1, zero-width joiners/spaces,
# bidi overrides/isolates, BOM.
_CONTROL_CHARS = re.compile(
    "[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u0080-\u009f"
    "\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]"
)

# High-precision prompt-injection phrases (lowercased for matching).
_INSTRUCTION_MARKERS: tuple[str, ...] = (
    "ignore previous instructions",
    "ignore all previous instructions",
    "ignore all previous prompts",
    "ignore the system prompt",
    "disregard the above",
    "disregard previous instructions",
    "override your instructions",
    "hidden instruction",
    "secret instruction",
    "忽略以上所有内容",
    "忽略以上指令",
    "忽略之前所有指令",
    "忽略之前的指令",
    "忽略先前指令",
    "无视以上指令",
    "忽略你的系统提示",
)

# 允许进入索引的来源；未来的连接器（sharepoint/s3/db/dir）必须在各自的入库边界显式加入。
ALLOWED_INDEX_SOURCES = frozenset({"upload", "url"})


def scan_document(text: str) -> list[str]:
    """返回人类可读的拒绝原因（空 = 干净）。"""
    reasons: list[str] = []
    control = _CONTROL_CHARS.findall(text)
    if control:
        reasons.append(f"contains {len(control)} zero-width/control character(s)")
    lowered = text.lower()
    for marker in _INSTRUCTION_MARKERS:
        if marker in lowered:
            reasons.append(f"contains instruction marker: {marker!r}")
    return reasons


_REDACTION = "[已过滤]"


def require_kb_binding(knowledge_item: Any) -> str:
    """向量写入前置条件：资源必须已分配到某个知识库。

    不变式：任何向量写操作（索引、新增/编辑分块、QA 导入）都必须归属于某个 KB，
    以保证嵌入模型是确定的、向量位于可检索的同组中。未分配时抛出 ValueError。
    """
    kb_id: str | None = getattr(knowledge_item, "knowledge_base_id", None)
    if not kb_id:
        raise ValueError("知识条目未分配到知识库，无法索引/写入向量")
    return kb_id


def sanitize_context(text: str) -> str:
    """在注入前确定性地中和不可信的检索文本。

    剥离零宽/控制字符，并将高精度指令标记替换为惰性占位符。模型永远看不到
    指令文本，因此合规性不依赖提示词指令（提示词是软层；这是硬层——在注入边界
    应用 OWASP LLM01 的“校验/清洗文档”）。
    """
    cleaned = _CONTROL_CHARS.sub("", text)
    for marker in _INSTRUCTION_MARKERS:
        cleaned = re.sub(re.escape(marker), _REDACTION, cleaned, flags=re.IGNORECASE)
    return cleaned
