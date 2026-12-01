"""LLM 输出与检索上下文的 PII 检测（OWASP LLM02）。

默认只检测并审计：命中内容会记入日志并作为告警事件上报，绝不静默改写。
``redact_pii`` 仅在注入边界使用，因为脱敏是明确的产品决策。

检测规则刻意保守（高精度、低召回）：邮箱 / 中国大陆手机号 /
18 位身份证号 / 明确带 ``sk-`` 前缀的 API 密钥。无标记的长随机字符串不会被判定，
因为被索引文档中存在大量不透明 ID。
"""

import re

PII_TYPES = ("email", "cn_phone", "cn_id", "api_key")

_EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
_CN_PHONE = re.compile(r"(?<!\d)1[3-9]\d{9}(?!\d)")
_CN_ID = re.compile(r"(?<!\d)\d{17}[\dXx](?!\d)")
_API_KEY = re.compile(r"(?i)\bsk-[A-Za-z0-9_-]{16,}")

_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("email", _EMAIL),
    ("cn_phone", _CN_PHONE),
    ("cn_id", _CN_ID),
    ("api_key", _API_KEY),
)


def scan_pii(text: str) -> list[dict[str, str]]:
    """每检测到一个 PII 出现就返回一条记录（按 type+match 去重）。

    每条记录：{"type": PII_TYPES 成员, "match": 截断后的匹配文本}。
    """
    found: list[dict[str, str]] = []
    seen: set[tuple[str, str]] = set()
    for ptype, pattern in _PATTERNS:
        for m in pattern.finditer(text):
            key = (ptype, m.group(0))
            if key in seen:
                continue
            seen.add(key)
            found.append({"type": ptype, "match": m.group(0)[:24]})
    return found


def redact_pii(text: str) -> str:
    """Replace detected PII with placeholders: ``[已脱敏:<type>]``."""
    out = text
    for ptype, pattern in _PATTERNS:
        out = pattern.sub(f"[已脱敏:{ptype}]", out)
    return out
