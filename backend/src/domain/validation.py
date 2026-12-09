"""可复用的领域校验规则 —— 纯函数，与传输层无关。

每个校验器只负责单一职责（SRP），并返回规范化后的值，
使调用方无需重复实现清理逻辑（PoLA）。
"""

from urllib.parse import urlparse

# 调用参数边界：key -> (中文名, 最小值, 最大值, 是否必须为整数)
MODEL_PARAM_RULES: dict[str, tuple[str, float, float, bool]] = {
    "rpm": ("RPM 上限", 1, 1_000_000, True),
    "tpm": ("TPM 上限", 1, 100_000_000, True),
    "timeout": ("超时", 1, 3600, True),
    "retry": ("重试次数", 0, 10, True),
    "temperature": ("温度", 0, 2, False),
    "max_tokens": ("最大 Tokens", 1, 1_048_576, True),
    "batch_size": ("批量大小", 1, 8192, True),
    "top_n": ("返回条数", 1, 100, True),
    "speed": ("语速", 0.25, 4, False),
}


def validate_model_params(params: dict[str, str] | None) -> dict[str, str] | None:
    """校验并规范化单个模型的高级调用参数。

    空值视为「使用默认值」直接放行；已知数值型参数必须落在合理区间内，
    否则抛出 ``ValueError``，避免 0 并发、-1 重试、温度 2.1 这类配置落库。
    """
    if params is None:
        return None
    normalized: dict[str, str] = {}
    for key, raw in params.items():
        value = str(raw).strip() if raw is not None else ""
        normalized[key] = value
        rule = MODEL_PARAM_RULES.get(key)
        if not rule or not value:
            continue
        label, minimum, maximum, integer = rule
        try:
            number = float(value)
        except ValueError as exc:
            raise ValueError(f"{label}必须是数字，收到 {value!r}") from exc
        if integer and not number.is_integer():
            raise ValueError(f"{label}必须是整数，收到 {value!r}")
        if number < minimum or number > maximum:
            raise ValueError(
                f"{label}需在 {minimum:g}–{maximum:g} 之间，收到 {value!r}"
            )
    return normalized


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
