"""Run 的凭据解析 —— 由 create_run 和 continue_run 共用。

密钥库查找链（key_id → 模型匹配 → 默认值）的单一来源，
返回 ``(api_key, api_base, model_settings)``。
"""

from typing import Any

from core.infra.logging_config import get_logger
from repository import get_api_key_for_model, get_api_key_for_use, get_default_api_key
from repository.keys_policy import is_model_enabled

logger = get_logger(__name__)


async def resolve_credentials(
    user_id: str,
    model: str,
    key_id: str | None = None,
    tolerate_vault_errors: bool = False,
) -> tuple[str | None, str | None, dict[str, Any]]:
    """为某个 run 解析 Key 链。

    查找链：显式 ``key_id`` → models 列表匹配 ``model`` 的 Key →
    用户默认 Key。返回 ``(api_key, api_base, model_settings)``。

    当 ``tolerate_vault_errors`` 为 True 时，密钥库故障会降级为
    返回 ``(None, None, {})`` 而非抛出异常（续写路径的行为）。
    """
    api_key: str | None = None
    api_base: str | None = None
    model_settings: dict[str, Any] = {}

    def _context_tokens(raw: Any) -> int | None:
        """把 ``128K`` / ``1M`` 这类上下文标签换算成 token 数。"""
        text = str(raw or "").strip().upper()
        if not text:
            return None
        multiplier = 1
        if text.endswith("K"):
            multiplier, text = 1024, text[:-1]
        elif text.endswith("M"):
            multiplier, text = 1024 * 1024, text[:-1]
        try:
            return int(float(text) * multiplier)
        except ValueError:
            return None

    def apply(entry: dict[str, Any]) -> None:
        nonlocal api_key, api_base, model_settings
        api_key = entry.get("api_key") or api_key
        api_base = entry.get("base_url") or api_base
        cfg = (entry.get("advanced_config") or {}).get(model) or {}
        params = dict(cfg.get("params") or {})
        context = dict(cfg.get("context") or {})
        if not params.get("max_tokens"):
            output_tokens = _context_tokens(context.get("output"))
            if output_tokens:
                params["max_tokens"] = str(output_tokens)
        model_settings = {
            "params": params,
            "context": context,
            "caps": list(cfg.get("caps") or []),
        }

    try:
        if key_id:
            entry = await get_api_key_for_use(key_id, user_id)
            if not entry:
                raise ValueError("所选 API Key 不可用，请重新选择或重新录入")
            if model and not is_model_enabled(entry.get("advanced_config"), model):
                raise ValueError("该模型已被禁用，请在模型管理中启用后重试")
            apply(entry)
        else:
            if not api_key and model:
                entry = await get_api_key_for_model(model, user_id)
                if entry:
                    apply(entry)
            if not api_key:
                entry = await get_default_api_key(user_id)
                if entry:
                    if model and not is_model_enabled(
                        entry.get("advanced_config"), model
                    ):
                        raise ValueError(
                            "该模型已被禁用，请在模型管理中启用后重试"
                        )
                    key_models = entry.get("models") or []
                    if model and key_models and model not in key_models:
                        raise ValueError(
                            f"模型「{model}」没有可用的 API Key，"
                            "请在模型管理中启用或添加"
                        )
                    apply(entry)
    except Exception:
        if not tolerate_vault_errors:
            raise
        logger.warning("Key vault lookup failed — using env var fallback")

    return api_key, api_base, model_settings
