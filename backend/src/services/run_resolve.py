"""Run 的凭据解析 —— 由 create_run 和 continue_run 共用。

密钥库查找链（key_id → 模型匹配 → 默认值）的单一来源，
返回 ``(api_key, api_base, image_model)``。
"""

from typing import Any

from core.infra.logging_config import get_logger
from repository import get_api_key_for_model, get_api_key_for_use, get_default_api_key

logger = get_logger(__name__)


async def resolve_credentials(
    user_id: str,
    model: str,
    key_id: str | None = None,
    tolerate_vault_errors: bool = False,
) -> tuple[str | None, str | None, bool]:
    """为某个 run 解析 Key 链。

    查找链：显式 ``key_id`` → models 列表匹配 ``model`` 的 Key →
    用户默认 Key。返回 ``(api_key, api_base, image_model)``。

    当 ``tolerate_vault_errors`` 为 True 时，密钥库故障会降级为
    返回 ``(None, None, False)`` 而非抛出异常（续写路径的行为）。
    """
    api_key: str | None = None
    api_base: str | None = None
    image_model = False

    def apply(entry: dict[str, Any]) -> None:
        nonlocal api_key, api_base, image_model
        api_key = entry.get("api_key") or api_key
        api_base = entry.get("base_url") or api_base
        image_model = (entry.get("model_types") or {}).get(model) == "image"

    try:
        if key_id:
            entry = await get_api_key_for_use(key_id, user_id)
            if not entry:
                raise ValueError("所选 API Key 不可用，请重新选择或重新录入")
            apply(entry)
        else:
            if not api_key and model:
                entry = await get_api_key_for_model(model, user_id)
                if entry:
                    apply(entry)
            if not api_key:
                entry = await get_default_api_key(user_id)
                if entry:
                    apply(entry)
    except Exception:
        if not tolerate_vault_errors:
            raise
        logger.warning("Key vault lookup failed — using env var fallback")

    return api_key, api_base, image_model
