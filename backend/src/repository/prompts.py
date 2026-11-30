"""提示词仓库——:class:`PromptDB` 的 CRUD。

用法::

    from repository import create_prompt, update_prompt

    prompt = await create_prompt({"name": "...", "category": "general", "content": "..."})
    updated = await update_prompt(prompt.id, {"content": "..."})  # version bumps to vX.Y.Z+1
"""

from re import fullmatch
from typing import Any

from core.infra.database import PromptDB
from sqlalchemy import desc

from repository.base import BaseRepository


class PromptRepository(BaseRepository[PromptDB]):
    model = PromptDB
    default_order = desc(PromptDB.updated_at)

    @staticmethod
    def to_dict(obj: PromptDB) -> dict[str, Any]:
        """将 PromptDB 行序列化为 JSON 安全的字典。"""
        return {
            "id": obj.id,
            "name": obj.name,
            "description": obj.description,
            "category": obj.category,
            "content": obj.content,
            "model": obj.model,
            "status": obj.status,
            "version": obj.version,
            "created_at": obj.created_at.isoformat(),
            "updated_at": obj.updated_at.isoformat(),
        }


# module-level aliases so callers import from `repository` without instantiating
get_prompts = PromptRepository.get_all
get_prompts_as_dicts = PromptRepository.get_all_as_dicts
get_prompt = PromptRepository.get_one


async def create_prompt(data: dict[str, Any]) -> PromptDB:
    """创建提示词并返回持久化后的行。"""
    return await PromptRepository.create_one(data)


def _bump_version(current: str) -> str:
    """递增语义化版本风格的字符串（vX.Y.Z → vX.Y.Z+1）。

    不符合格式的输入会重置为 v1.0.1 基线，确保该列始终持有可解析的值。
    """
    match = fullmatch(r"v(\d+)\.(\d+)\.(\d+)", current.strip())
    if not match:
        return "v1.0.1"
    major, minor, patch = (int(g) for g in match.groups())
    return f"v{major}.{minor}.{patch + 1}"


async def update_prompt(entity_id: str, data: dict[str, Any]) -> PromptDB | None:
    """更新提示词并递增其版本列。未找到返回 None。"""
    existing = await PromptRepository.get_one(entity_id)
    if existing is None:
        return None
    data = {**data, "version": _bump_version(existing.version)}
    return await PromptRepository.update_one(entity_id, data)


async def delete_prompt(entity_id: str) -> bool:
    """按 ID 删除提示词。删除成功返回 True，未找到返回 False。"""
    return await PromptRepository.delete_one(entity_id)
