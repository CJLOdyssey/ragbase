"""Prompt 的 CRUD API 路由。

Prompt 是全局共享资源（非按用户隔离）：与资源/监控不同，
此处不应用用户隔离 —— 每个已认证用户看到的都是同一个 Prompt 库。
认证由 AuthMiddleware 强制执行；此处有意未使用 get_user_id。
"""

from typing import Any

from core.audit import log_audit
from core.error_codes import ErrorCode, error_response
from core.infra.logging_config import get_logger
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from repository import create_prompt, delete_prompt, get_prompts_as_dicts, update_prompt
from repository.prompts import PromptRepository
from sqlalchemy.ext.asyncio import AsyncSession

logger = get_logger(__name__)
router = APIRouter(tags=["prompts"])


class PromptCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=64)
    description: str = ""
    category: str = Field(..., min_length=1)
    content: str = Field(..., min_length=1)
    model: str | None = None
    status: str | None = None


class PromptUpdate(BaseModel):
    name: str | None = None
    description: str | None = None
    category: str | None = None
    content: str | None = None
    model: str | None = None
    status: str | None = None


class PromptCategoryOut(BaseModel):
    value: str
    label: str


class PromptOut(BaseModel):
    id: str
    name: str
    description: str | None
    category: str
    content: str
    model: str | None
    status: str | None
    version: str
    created_at: str
    updated_at: str


@router.get("/api/prompts/categories", response_model=list[PromptCategoryOut])
async def list_prompt_categories() -> Any:
    return [
        {"value": "system", "label": "系统提示词"},
        {"value": "user", "label": "用户提示词"},
        {"value": "meta", "label": "元提示词"},
    ]


@router.get("/api/prompts", response_model=list[PromptOut])
async def list_prompts(category: str | None = None) -> Any:
    """列出所有 Prompt，可按类别筛选。"""
    try:
        prompts = await get_prompts_as_dicts()
        if category:
            prompts = [p for p in prompts if p["category"] == category]
        return prompts
    except Exception as e:
        logger.error("Error listing prompts: %s", e, exc_info=True)
        raise error_response(ErrorCode.INTERNAL_ERROR) from e


async def _snapshot_prompt(resource_id: str, session: AsyncSession | None = None) -> Any:
    """在保存 Prompt 后创建版本快照。"""
    try:
        from repository.snapshot_helper import build_table_snapshot, with_session
        from repository.versions import create_version as _cv

        async def _save(s: Any, rt: str, rid: str, **kw: Any) -> None:
            from repository.prompts import get_prompt
            item = await get_prompt(rid)
            if not item:
                return
            snapshot = build_table_snapshot(item)
            await _cv(s, rt, rid, snapshot, "system")

        await with_session(
            _save,
            resource_type="prompt",
            resource_id=resource_id,
            session=session,
        )
    except Exception:
        logger.warning("Version snapshot failed for prompt %s", resource_id, exc_info=True)

@router.post("/api/prompts", status_code=201, response_model=PromptOut)
async def add_prompt(req: PromptCreate) -> Any:
    """创建新的 Prompt。"""
    try:
        p = await create_prompt(req.model_dump())
        await _snapshot_prompt(p.id)
        await log_audit("create", "prompt", p.name, "创建成功")
        return PromptRepository.to_dict(p)
    except Exception as e:
        logger.error("Error creating prompt: %s", e, exc_info=True)
        raise error_response(ErrorCode.INTERNAL_ERROR) from e


@router.put("/api/prompts/{prompt_id}", response_model=PromptOut)
async def edit_prompt(prompt_id: str, req: PromptUpdate) -> Any:
    """更新已有的 Prompt。"""
    try:
        p = await update_prompt(prompt_id, req.model_dump(exclude_unset=True))
        if not p:
            raise error_response(ErrorCode.PROMPT_NOT_FOUND, detail="提示词不存在")
        await _snapshot_prompt(prompt_id)
        await log_audit("update", "prompt", p.name, "更新成功")
        return PromptRepository.to_dict(p)
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error updating prompt: %s", e, exc_info=True)
        raise error_response(ErrorCode.INTERNAL_ERROR) from e


@router.delete("/api/prompts/{prompt_id}", status_code=204)
async def remove_prompt(prompt_id: str) -> None:
    """按 ID 删除提示词。"""
    try:
        from repository import get_prompt
        target = await get_prompt(prompt_id)
        prompt_name = target.name if target else prompt_id
        ok = await delete_prompt(prompt_id)
        if not ok:
            raise error_response(ErrorCode.PROMPT_NOT_FOUND, detail="提示词不存在")
        await log_audit("delete", "prompt", prompt_name, "删除成功")
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error deleting prompt: %s", e, exc_info=True)
        raise error_response(ErrorCode.INTERNAL_ERROR) from e
