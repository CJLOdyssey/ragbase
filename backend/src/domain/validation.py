"""可复用的领域校验规则 —— 纯函数，与传输层无关。

每个校验器只负责单一职责（SRP），并返回规范化后的值，
使调用方无需重复实现清理逻辑（PoLA）。
"""

from urllib.parse import urlparse


def validate_base_url(v: str | None) -> str | None:
    """规范化并校验可选的 API base URL。

    - ``None`` / 空 / 空白 → ``None``（调用方使用提供商默认值）
    - 必须是绝对 http(s) URL，否则抛出 ``ValueError``。

    防止存入垃圾数据后被拼接到请求路径中，如 ``{base_url}/embeddings``
    （例如混入邮箱会生成 ``admin@example.com/embeddings`` →
    调用时直接失败）。
    """
    if v is None:
        return None
    v = v.strip()
    if not v:
        return None
    parsed = urlparse(v)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError(
            "base_url 必须是合法的 http(s) 地址"
            "（如 https://api.siliconflow.cn/v1），"
            f"收到: {v!r}"
        )
    return v
