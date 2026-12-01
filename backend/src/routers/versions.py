"""版本历史 API —— 通用版本快照管理。

不依赖任何业务实体类型（避免 Stamp Coupling/标记耦合）。
资源类型和 ID 均以简单字符串形式传入。

所有权约定（QA A5-04）：API 接受请求前，每个 ``resource_type``
都必须已在 ``KNOWN_RESOURCE_TYPES`` 中注册。当前注册的类型
都是全局共享资源（按设计，prompt 快照对所有已认证用户
可见且可编辑），
因此暂不进行按用户的所有权校验。当此处加入私有实体类型时，
必须配套提供按资源类型索引的所有权解析器 ——
不可重新开放无类型的读/写访问。
"""

from typing import Any

from auth import get_user_id
from core.error_codes import ErrorCode, error_response
from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel
from repository.deps import get_session
from repository.versions import (
    create_version,
    get_version,
    list_versions,
)
from sqlalchemy.ext.asyncio import AsyncSession

router = APIRouter(tags=["versions"])

# 支持快照的资源类型。"prompt" 是全局共享资源；
# 私有实体加入时需扩展归属解析器。
KNOWN_RESOURCE_TYPES: frozenset[str] = frozenset({"prompt"})


class CreateVersionRequest(BaseModel):
    resource_type: str
    resource_id: str
    snapshot: dict[str, Any]


def _require_known_resource_type(resource_type: str) -> None:
    """拒绝未注册的资源类型，而不是盲目地对其进行查询。"""
    if resource_type not in KNOWN_RESOURCE_TYPES:
        raise error_response(
            ErrorCode.INVALID_REQUEST,
            detail=f"未知资源类型 {resource_type!r}；"
            f"已知类型：{sorted(KNOWN_RESOURCE_TYPES)}",
        )


@router.get("/api/versions/detail/{version_id}")
async def api_get_version(
    version_id: str,
    session: AsyncSession = Depends(get_session),
) -> Any:
    """根据 ID 获取单个版本。"""
    v = await get_version(session, version_id)
    if not v:
        raise error_response(ErrorCode.VERSION_NOT_FOUND, detail="版本不存在")
    return v


# 必须声明在参数化路由之前：FastAPI 按声明顺序匹配，
# 否则下方的 ``detail`` 会被当作 resource_type 捕获。
@router.get("/api/versions/{resource_type}/{resource_id}")
async def api_list_versions(
    resource_type: str,
    resource_id: str,
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    cursor: str | None = Query(None, description="上一页最后一条的 version id；提供时走 keyset 分页"),
    session: AsyncSession = Depends(get_session),
) -> Any:
    """列出某个资源的版本历史。

    传 ``cursor`` 时走稳定的游标分页（新版本插入不会导致重复/漏项）；
    不传时保留 offset 兼容既有调用方。响应仍为数组，前端无需改动。
    """
    _require_known_resource_type(resource_type)
    return await list_versions(
        session, resource_type, resource_id, limit, offset, cursor
    )


@router.post("/api/versions", status_code=201)
async def api_create_version(
    req: CreateVersionRequest,
    request: Request,
    session: AsyncSession = Depends(get_session),
) -> Any:
    """为任意资源类型创建版本快照。"""
    _require_known_resource_type(req.resource_type)
    user_id = get_user_id(request)
    result = await create_version(
        session,
        req.resource_type,
        req.resource_id,
        req.snapshot,
        user_id,
    )
    # Depends(get_session) 在退出时关闭会话，从而
    # 回滚未提交的更改——必须在此提交，否则快照静默
    # 不会持久化（API 返回 201 但未写入）。
    await session.commit()
    return result
