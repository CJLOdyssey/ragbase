"""管理员用户管理 API 路由——需要管理员角色。

覆盖用户治理的完整闭环：
- 列表（搜索 / 角色 / 状态筛选 / 活跃时间排序）与全量 KPI 聚合；
- 创建账号（邀请）、角色修改、启用/停用、重置密码、删除；
- 所有写操作带「最后一名启用管理员」保护，并写入审计日志。
"""

import asyncio
import re
import secrets
import string
from datetime import UTC, datetime
from typing import Any, Literal

import bcrypt
from auth.auth_rbac import require_role
from core.audit import log_audit
from core.error_codes import ErrorCode, error_response
from core.infra.database import (
    AttachmentDB,
    KnowledgeBaseDB,
    KnowledgeItemDB,
    PromptDB,
    RefreshTokenDB,
    RoleDB,
    SessionDB,
    UserApiKey,
    UserDB,
    UserRoleDB,
    get_session_factory,
)
from core.infra.logging_config import get_logger
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, EmailStr, Field
from pydantic.alias_generators import to_camel
from repository.auth import get_user_roles
from sqlalchemy import delete as sa_delete
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

logger = get_logger(__name__)
router = APIRouter(tags=["admin-users"])

RoleName = Literal["admin", "member", "auditor"]
ROLE_NAMES: tuple[str, ...] = ("admin", "member", "auditor")


class UserInfo(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    user_id: str
    email: str
    name: str
    role: str
    is_active: bool
    created_at: str
    last_active_at: str | None = None


class UserListOut(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    users: list[UserInfo]
    total: int


class UserStatsOut(BaseModel):
    """全量 KPI —— 与分页无关，任意页看到同一组数字。"""

    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    total: int
    active: int
    inactive: int
    admin: int
    auditor: int
    member: int


class CreateUserIn(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    email: EmailStr
    name: str | None = Field(default=None, max_length=64)
    role: RoleName = "member"


class CreateUserOut(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    user: UserInfo
    temporary_password: str


class ResetPasswordOut(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    temporary_password: str


class UpdateRoleIn(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    role: RoleName


class UpdateStatusIn(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    is_active: bool


class BatchDeleteIn(BaseModel):
    """批量删除请求：只收 id 列表，服务端逐条重做单删保护。"""

    ids: list[str] = Field(min_length=1, max_length=50)


class BatchDeleteFailure(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    user_id: str
    code: str
    message: str


class BatchDeleteOut(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    deleted: list[str]
    failed: list[BatchDeleteFailure]


# ── 内部工具 ────────────────────────────────────────────────────────────────

_TEMP_UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ"
_TEMP_LOWER = "abcdefghijkmnopqrstuvwxyz"
_TEMP_DIGITS = "23456789"
_TEMP_SPECIAL = "!@#$%^&*"


def generate_temporary_password(length: int = 12) -> str:
    """生成满足密码策略的临时密码（大小写/数字/特殊字符各至少一个）。"""
    pools = (_TEMP_UPPER, _TEMP_LOWER, _TEMP_DIGITS, _TEMP_SPECIAL)
    chars = [secrets.choice(pool) for pool in pools]
    all_chars = "".join(pools) + string.ascii_letters
    chars.extend(secrets.choice(all_chars) for _ in range(max(0, length - len(chars))))
    secrets.SystemRandom().shuffle(chars)
    return "".join(chars)


async def _hash_password(password: str) -> str:
    """bcrypt 是 CPU 密集操作，放到事件循环之外执行。"""
    return await asyncio.to_thread(
        lambda: bcrypt.hashpw(password.encode(), bcrypt.gensalt(rounds=12)).decode()
    )


def _user_info(user: UserDB, role: str) -> UserInfo:
    return UserInfo(
        user_id=user.id,
        email=user.email,
        name=user.username,
        role=role,
        is_active=user.is_active,
        created_at=user.created_at.isoformat() if user.created_at else "",
        last_active_at=(
            user.last_active_at.isoformat() if user.last_active_at else None
        ),
    )


async def _unique_username(session: AsyncSession, base: str) -> str:
    """在 users.username 唯一约束下生成可用用户名（超长自动截断）。"""
    candidate = base[:64] or "user"
    suffix = 2
    while True:
        exists = (
            await session.execute(select(UserDB.id).where(UserDB.username == candidate))
        ).scalar_one_or_none()
        if exists is None:
            return candidate
        tail = f"-{suffix}"
        candidate = f"{base[: 64 - len(tail)]}{tail}"
        suffix += 1


async def _active_admin_count(session: AsyncSession) -> int:
    """统计「启用状态 + admin 角色」的用户数——防锁死系统的判定口径。"""
    admin_role_id = (
        await session.execute(select(RoleDB.id).where(RoleDB.name == "admin"))
    ).scalar_one_or_none()
    if admin_role_id is None:
        return 0
    return (
        await session.execute(
            select(func.count(func.distinct(UserRoleDB.user_id)))
            .select_from(UserRoleDB)
            .join(UserDB, UserDB.id == UserRoleDB.user_id)
            .where(
                UserRoleDB.role_id == admin_role_id,
                UserDB.is_active.is_(True),
            )
        )
    ).scalar() or 0


async def _owned_data_counts(session: AsyncSession, user_id: str) -> dict[str, int]:
    """统计用户名下的业务数据，用于删除前的阻断判断。"""
    checks = {
        "知识库": select(func.count()).select_from(KnowledgeBaseDB).where(
            KnowledgeBaseDB.user_id == user_id
        ),
        "知识条目": select(func.count()).select_from(KnowledgeItemDB).where(
            KnowledgeItemDB.user_id == user_id
        ),
        "会话": select(func.count()).select_from(SessionDB).where(
            SessionDB.user_id == user_id
        ),
        "附件": select(func.count()).select_from(AttachmentDB).where(
            AttachmentDB.user_id == user_id
        ),
        "密钥": select(func.count()).select_from(UserApiKey).where(
            UserApiKey.user_id == user_id
        ),
        "提示词": select(func.count()).select_from(PromptDB).where(
            PromptDB.owner_id == user_id
        ),
    }
    return {
        name: int((await session.execute(stmt)).scalar() or 0)
        for name, stmt in checks.items()
    }


async def _get_user_or_404(session: AsyncSession, user_id: str) -> UserDB:
    user = await session.get(UserDB, user_id)
    if user is None:
        raise error_response(ErrorCode.USER_NOT_FOUND)
    return user


# ── 列表与统计 ──────────────────────────────────────────────────────────────


@router.get("/api/admin/users", response_model=UserListOut)
async def list_users(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    search: str | None = None,
    role: RoleName | None = None,
    status: Literal["active", "inactive"] | None = None,
    sort_by: Literal["created_at", "last_active"] = "created_at",
    sort_order: Literal["asc", "desc"] = "desc",
    admin: Any = Depends(require_role("admin")),
) -> Any:
    """列出所有用户（仅管理员），支持搜索、角色/状态筛选与活跃时间排序。"""
    factory = get_session_factory()
    async with factory() as session:
        query = select(UserDB)
        count_query = select(func.count(func.distinct(UserDB.id))).select_from(UserDB)

        if search:
            search_pattern = f"%{search}%"
            search_filter = (UserDB.email.ilike(search_pattern)) | (
                UserDB.username.ilike(search_pattern)
            )
            query = query.where(search_filter)
            count_query = count_query.where(search_filter)

        if role:
            query = (
                query.join(UserRoleDB, UserRoleDB.user_id == UserDB.id)
                .join(RoleDB, RoleDB.id == UserRoleDB.role_id)
                .where(RoleDB.name == role)
            )
            count_query = (
                count_query.join(UserRoleDB, UserRoleDB.user_id == UserDB.id)
                .join(RoleDB, RoleDB.id == UserRoleDB.role_id)
                .where(RoleDB.name == role)
            )

        if status:
            status_filter = UserDB.is_active.is_(status == "active")
            query = query.where(status_filter)
            count_query = count_query.where(status_filter)

        total = (await session.execute(count_query)).scalar() or 0

        sort_column = (
            UserDB.last_active_at if sort_by == "last_active" else UserDB.created_at
        )
        order = sort_column.asc() if sort_order == "asc" else sort_column.desc()
        # 从未活跃过的账号始终排在最后，避免 NULL 混在「最近」一侧。
        order = order.nulls_last()

        offset = (page - 1) * page_size
        query = query.order_by(order).offset(offset).limit(page_size)

        users_db = (await session.execute(query)).scalars().all()

        users: list[UserInfo] = []
        for u in users_db:
            roles = await get_user_roles(u.id)
            users.append(_user_info(u, roles[0] if roles else "member"))

        return UserListOut(users=users, total=total)


@router.get("/api/admin/users/stats", response_model=UserStatsOut)
async def user_stats(
    admin: Any = Depends(require_role("admin")),
) -> Any:
    """全量用户 KPI 聚合（与分页无关）。

    KPI 必须由服务端按全量数据计算——前端用「当前页数组」统计角色，
    会在管理员不在本页时显示 0，是产品界面里最容易被识破的数据错误。
    """
    factory = get_session_factory()
    async with factory() as session:
        total = (
            await session.execute(select(func.count()).select_from(UserDB))
        ).scalar() or 0
        active = (
            await session.execute(
                select(func.count())
                .select_from(UserDB)
                .where(UserDB.is_active.is_(True))
            )
        ).scalar() or 0

        role_rows = (
            await session.execute(
                select(RoleDB.name, func.count(func.distinct(UserRoleDB.user_id)))
                .join(UserRoleDB, RoleDB.id == UserRoleDB.role_id)
                .group_by(RoleDB.name)
            )
        ).all()
        role_counts = {str(name): int(count) for name, count in role_rows}

        admin_count = role_counts.get("admin", 0)
        auditor_count = role_counts.get("auditor", 0)
        # 未分配角色行的用户在列表里显示为 member，KPI 口径保持一致。
        unassigned = max(0, total - sum(role_counts.values()))
        member_count = role_counts.get("member", 0) + unassigned

        return UserStatsOut(
            total=total,
            active=active,
            inactive=max(0, total - active),
            admin=admin_count,
            auditor=auditor_count,
            member=member_count,
        )


# ── 创建 / 角色 / 状态 ──────────────────────────────────────────────────────


@router.post("/api/admin/users", response_model=CreateUserOut, status_code=201)
async def create_user(
    req: CreateUserIn,
    admin: Any = Depends(require_role("admin")),
) -> Any:
    """管理员创建账号（邀请）。

    后端尚未接入邮件服务，因此这里直接创建已验证账号，并一次性返回
    临时密码——由管理员转交用户，界面明确说明「仅显示一次」。
    """
    email = str(req.email).lower().strip()
    factory = get_session_factory()
    async with factory() as session:
        exists = (
            await session.execute(select(UserDB.id).where(UserDB.email == email))
        ).scalar_one_or_none()
        if exists is not None:
            raise error_response(ErrorCode.AUTH_EMAIL_EXISTS, detail="该邮箱已存在")

        role = (
            await session.execute(select(RoleDB).where(RoleDB.name == req.role))
        ).scalar_one_or_none()
        if role is None:
            raise error_response(ErrorCode.INVALID_REQUEST, detail=f"角色「{req.role}」不存在")

        base_name = re.sub(
            r"[\s\x00-\x1f]+", "_", (req.name or email.split("@")[0]).strip()
        ).strip("_")
        username = await _unique_username(session, base_name or email.split("@")[0])

        temp_password = generate_temporary_password()
        user = UserDB(
            email=email,
            username=username,
            password_hash=await _hash_password(temp_password),
            is_active=True,
            is_verified=True,
            auth_provider="email",
        )
        session.add(user)
        await session.flush()
        session.add(UserRoleDB(user_id=user.id, role_id=role.id))
        await session.commit()

        await log_audit("create", "user", email, f"创建成功（角色 {req.role}）")
        logger.info("Admin %s created user %s (%s)", admin.id, user.id, email)
        return CreateUserOut(
            user=_user_info(user, req.role),
            temporary_password=temp_password,
        )


@router.put("/api/admin/users/{user_id}/role")
async def update_user_role(
    user_id: str,
    req: UpdateRoleIn,
    admin: Any = Depends(require_role("admin")),
) -> Any:
    """更新用户角色（仅管理员），并防止把最后一名启用管理员降级。"""
    factory = get_session_factory()
    async with factory() as session:
        user = await _get_user_or_404(session, user_id)

        role = (
            await session.execute(select(RoleDB).where(RoleDB.name == req.role))
        ).scalar_one_or_none()
        if role is None:
            raise error_response(ErrorCode.INVALID_REQUEST, detail=f"角色「{req.role}」不存在")

        target_roles = await get_user_roles(user_id)
        target_is_admin = "admin" in target_roles
        if (
            target_is_admin
            and req.role != "admin"
            and user.is_active
            and await _active_admin_count(session) <= 1
        ):
            raise error_response(ErrorCode.USER_LAST_ADMIN)

        await session.execute(sa_delete(UserRoleDB).where(UserRoleDB.user_id == user_id))
        session.add(UserRoleDB(user_id=user_id, role_id=role.id))
        await session.commit()

        await log_audit("update", "user", user.email, f"角色更新为 {req.role}")
        logger.info("Admin %s updated user %s role to %s", admin.id, user_id, req.role)
        return {"updated": True, "user_id": user_id, "role": req.role}


@router.put("/api/admin/users/{user_id}/status")
async def update_user_status(
    user_id: str,
    req: UpdateStatusIn,
    admin: Any = Depends(require_role("admin")),
) -> Any:
    """切换用户的激活状态（仅管理员）。"""
    factory = get_session_factory()
    async with factory() as session:
        user = await _get_user_or_404(session, user_id)

        # 停用最后一个启用状态的管理员会让所有人都无法管理（OWASP A01/A07）。
        if not req.is_active:
            target_roles = await get_user_roles(user_id)
            if "admin" in target_roles and await _active_admin_count(session) <= 1:
                raise error_response(ErrorCode.USER_LAST_ADMIN)

        user.is_active = req.is_active
        await session.commit()
        await log_audit("update", "user", user.email, "启用" if req.is_active else "停用")
        logger.info("Admin %s updated user %s status to %s", admin.id, user_id, req.is_active)
        return {"updated": True, "user_id": user_id, "is_active": req.is_active}


# ── 重置密码 / 删除 ─────────────────────────────────────────────────────────


@router.post(
    "/api/admin/users/{user_id}/reset-password",
    response_model=ResetPasswordOut,
)
async def reset_user_password(
    user_id: str,
    admin: Any = Depends(require_role("admin")),
) -> Any:
    """管理员为用户重置密码：生成临时密码、撤销旧会话并一次性返回密码。"""
    if user_id == admin.id:
        raise error_response(
            ErrorCode.USER_SELF_ACTION,
            detail="不能通过用户管理重置自己的密码，请使用「修改密码」功能",
        )

    factory = get_session_factory()
    async with factory() as session:
        user = await _get_user_or_404(session, user_id)

        temp_password = generate_temporary_password()
        user.password_hash = await _hash_password(temp_password)
        user.failed_login_attempts = 0
        user.locked_until = None

        # 旧 refresh token 必须失效：重置密码的同时终止已有会话。
        now = datetime.now(UTC)
        tokens = (
            await session.execute(
                select(RefreshTokenDB).where(
                    RefreshTokenDB.user_id == user_id,
                    RefreshTokenDB.revoked_at.is_(None),
                )
            )
        ).scalars().all()
        for token in tokens:
            token.revoked_at = now

        await session.commit()
        await log_audit("update", "user", user.email, "重置密码")
        logger.info("Admin %s reset password for user %s", admin.id, user_id)
        return ResetPasswordOut(temporary_password=temp_password)


async def _delete_user_in_session(
    session: AsyncSession, admin_id: str, user_id: str
) -> str:
    """单条删除的核心保护与清理；返回邮箱供审计。不在此处 commit。"""
    if user_id == admin_id:
        raise error_response(
            ErrorCode.USER_SELF_ACTION, detail="不能删除当前登录的账号"
        )

    user = await _get_user_or_404(session, user_id)
    email = user.email

    target_roles = await get_user_roles(user_id)
    if "admin" in target_roles and await _active_admin_count(session) <= 1:
        raise error_response(ErrorCode.USER_LAST_ADMIN)

    owned = await _owned_data_counts(session, user_id)
    blocking = {name: count for name, count in owned.items() if count > 0}
    if blocking:
        summary = "、".join(f"{name} {count}" for name, count in blocking.items())
        raise error_response(
            ErrorCode.USER_DELETE_BLOCKED,
            detail=f"该用户名下仍有 {summary}，请先清理或改为停用",
        )

    await session.execute(sa_delete(UserRoleDB).where(UserRoleDB.user_id == user_id))
    await session.execute(
        sa_delete(RefreshTokenDB).where(RefreshTokenDB.user_id == user_id)
    )
    await session.delete(user)
    return email


@router.delete("/api/admin/users/{user_id}")
async def delete_user(
    user_id: str,
    admin: Any = Depends(require_role("admin")),
) -> Any:
    """删除用户（仅管理员）。

    两道保护：
    1. 不能删除自己，也不能删除最后一个启用管理员；
    2. 用户名下仍有业务数据时拒绝删除，改用停用——避免留下无主的知识库、
       会话与密钥，形成数据孤岛。
    """
    factory = get_session_factory()
    async with factory() as session:
        email = await _delete_user_in_session(session, admin.id, user_id)
        await session.commit()

        await log_audit("delete", "user", email, "删除成功")
        logger.info("Admin %s deleted user %s", admin.id, user_id)
        return {"deleted": True, "user_id": user_id}


@router.post("/api/admin/users/batch-delete", response_model=BatchDeleteOut)
async def batch_delete_users(
    req: BatchDeleteIn,
    admin: Any = Depends(require_role("admin")),
) -> Any:
    """逐条批量删除：每条独立重做单删保护，成功即提交，失败不阻断其余项。

    不做级联删除；资源占用、自己、最后管理员等理由逐条返回，前端据此汇总。
    """
    deleted: list[str] = []
    failed: list[BatchDeleteFailure] = []
    factory = get_session_factory()

    async with factory() as session:
        seen: set[str] = set()
        for user_id in req.ids:
            if user_id in seen:
                continue
            seen.add(user_id)
            try:
                email = await _delete_user_in_session(session, admin.id, user_id)
                await session.commit()
                deleted.append(user_id)
                await log_audit("delete", "user", email, "批量删除成功")
                logger.info("Admin %s batch-deleted user %s", admin.id, user_id)
            except HTTPException as exc:
                payload: dict[str, Any] = exc.detail if isinstance(exc.detail, dict) else {}
                raw_error = payload.get("error")
                error = raw_error if isinstance(raw_error, dict) else {}
                failed.append(
                    BatchDeleteFailure(
                        user_id=user_id,
                        code=str(error.get("code", ErrorCode.INVALID_REQUEST.value)),
                        message=str(error.get("message", "删除失败")),
                    )
                )
            except Exception:
                await session.rollback()
                failed.append(
                    BatchDeleteFailure(
                        user_id=user_id,
                        code=ErrorCode.INVALID_REQUEST.value,
                        message="删除失败，请稍后重试",
                    )
                )

    return BatchDeleteOut(deleted=deleted, failed=failed)
