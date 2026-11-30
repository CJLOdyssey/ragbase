"""用户资料接口：配置与当前用户。"""

from typing import Any

from auth import CurrentUser, get_current_user
from core.error_codes import ErrorCode, error_response
from fastapi import APIRouter, Depends
from repository.auth import (
    get_user_by_email,
    get_user_by_id,
    get_user_roles,
)

from .schemas import AuthConfigResponse, UserResponse

router = APIRouter(tags=["auth"])


@router.get("/config", response_model=AuthConfigResponse)
def auth_config() -> Any:
    """返回当前的认证模式及启用状态。"""
    return AuthConfigResponse(enabled=True, mode="rbac")


@router.get("/me", response_model=UserResponse)
async def me(current_user: CurrentUser = Depends(get_current_user)) -> Any:
    """返回当前已认证用户的资料。"""
    user = await get_user_by_email(current_user.email)
    if user is None:
        user = await get_user_by_id(current_user.id)
    if user is None:
        raise error_response(ErrorCode.AUTH_USER_NOT_FOUND, detail="用户不存在")
    roles = await get_user_roles(user.id)
    return UserResponse(
        id=user.id,
        email=user.email,
        username=user.username,
        roles=roles,
        is_verified=user.is_verified,
    )
