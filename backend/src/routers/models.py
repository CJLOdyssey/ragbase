"""可用模型 API 路由。

返回用户可在前端选择的模型列表。
模型读取自 user_api_keys 表 —— 每个激活的 Key 都会将其配置的
模型加入可用列表。
"""

from typing import Any

from auth import get_user_id
from core.infra.logging_config import get_logger
from domain.model_types import infer_model_type
from fastapi import APIRouter, Request
from pydantic import BaseModel
from repository import get_api_keys
from repository.keys_policy import is_model_enabled

from routers.providers import PROVIDERS

logger = get_logger(__name__)
router = APIRouter(tags=["models"])


class ModelInfo(BaseModel):
    id: str
    label: str
    provider: str
    type: str = "llm"


async def _get_models_from_keys(user_id: str) -> list[ModelInfo]:
    """根据数据库中用户激活的 API Key 构建模型列表。"""
    try:
        keys = await get_api_keys(user_id)
    except Exception as e:
        logger.warning("Failed to load keys for model list: %s", e)
        return []

    seen: set[str] = set()
    models: list[ModelInfo] = []

    for k in keys:
        if not k.get("is_active"):
            continue
        provider = k.get("provider", "custom")
        provider_label = (
            PROVIDERS.get(provider, {}).get("name") or provider.title()
        )
        types_map = k.get("model_types") or {}
        advanced_config = k.get("advanced_config") or {}
        for model_id in k.get("models", []):
            if not is_model_enabled(advanced_config, model_id):
                continue
            if model_id in seen:
                continue
            seen.add(model_id)
            models.append(
                ModelInfo(
                    id=model_id,
                    label=model_id,
                    provider=provider_label,
                    type=types_map.get(model_id) or infer_model_type(model_id, provider),
                )
            )

    return models


async def get_user_models(user_id: str) -> list[ModelInfo]:
    """供其他路由使用的公开访问器（例如知识库嵌入模型校验）。"""
    return await _get_models_from_keys(user_id)


def embedding_model_ids(models: list[ModelInfo]) -> set[str]:
    """被归类为支持嵌入的模型 ID。"""
    return {m.id for m in models if m.type == "embedding"}


@router.get("/api/models", response_model=list[ModelInfo])
async def list_models(request: Request) -> Any:
    """从用户激活的 API Key 中返回可用模型。"""
    user_id = get_user_id(request)
    return await _get_models_from_keys(user_id)
