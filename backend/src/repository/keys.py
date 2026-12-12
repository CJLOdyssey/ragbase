"""API keys 仓库——从 keys_crud 和 keys_connectivity 子模块再导出。

用法::

    from repository.keys import create_api_key, get_api_keys, fetch_models_for_provider

    keys = await get_api_keys(user_id)  # masked, never plaintext
    result = await fetch_models_for_provider(provider, api_key, base_url)
"""

from repository.keys_connectivity import (  # noqa: F401 — 门面再导出：`from repository.keys import ...` 口径不变
    fetch_models_for_provider,
    test_api_key_connection,
)
from repository.keys_crud import (  # noqa: F401 — 同上：keys 仓库对外统一入口
    create_api_key,
    delete_api_key,
    get_api_key_for_model,
    get_api_key_for_use,
    get_api_keys,
    get_default_api_key,
    get_embedding_api_key,
    get_embedding_config,
    get_key_usage_daily,
    get_llm_config,
    get_rerank_config,
    log_key_usage,
    update_api_key,
)

__all__ = [
    "create_api_key",
    "delete_api_key",
    "fetch_models_for_provider",
    "get_api_key_for_model",
    "get_api_key_for_use",
    "get_api_keys",
    "get_default_api_key",
    "get_embedding_api_key",
    "get_embedding_config",
    "get_rerank_config",
    "get_key_usage_daily",
    "get_llm_config",
    "log_key_usage",
    "test_api_key_connection",
    "update_api_key",
]
