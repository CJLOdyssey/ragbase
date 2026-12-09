"""质量监控的请求范围依赖：本人/全站 + 知识库维度。

放在独立模块，避免每个端点重复解析管理员权限与知识库会话反查。
"""

from dataclasses import dataclass
from typing import Annotated

from auth import CurrentUser, get_user_id, require_role
from core.error_codes import ErrorCode, error_response
from fastapi import Depends, Query, Request
from repository.monitoring_filter import MonitoringFilter, build_monitoring_filter


@dataclass(frozen=True)
class MonitoringScope:
    """一次监控请求已解析的可见范围。"""

    filter: MonitoringFilter
    all_users: bool
    scope: str
    knowledge_base_id: str | None
    current_user: CurrentUser


async def monitoring_scope(
    request: Request,
    current_user: Annotated[
        CurrentUser, Depends(require_role("admin", "auditor"))
    ],
    scope: str = Query("me", pattern="^(me|all)$"),
    knowledge_base_id: str | None = Query(None, max_length=36),
) -> MonitoringScope:
    """解析 ``scope``/``knowledge_base_id``；全站视角仅限管理员。"""
    all_users = scope == "all"
    if all_users and "admin" not in current_user.roles:
        raise error_response(
            ErrorCode.AUTH_INSUFFICIENT_ROLE,
            detail="仅管理员可查看全站质量数据",
        )
    filt = await build_monitoring_filter(
        get_user_id(request),
        all_users=all_users,
        knowledge_base_id=knowledge_base_id,
    )
    return MonitoringScope(
        filter=filt,
        all_users=all_users,
        scope=scope,
        knowledge_base_id=knowledge_base_id,
        current_user=current_user,
    )
