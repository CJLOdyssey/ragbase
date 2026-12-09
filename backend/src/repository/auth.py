"""认证仓库——用户查询、凭据管理与令牌轮换。"""

import hashlib
import secrets
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from core.infra.database import (
    RefreshTokenDB,
    RoleDB,
    UserDB,
    UserRoleDB,
    get_session_factory,
)
from sqlalchemy import select


async def get_user_by_email(email: str) -> UserDB | None:
    """按邮箱地址查询用户。"""
    factory = get_session_factory()
    async with factory() as session:
        result = await session.execute(select(UserDB).where(UserDB.email == email))
        return result.scalar_one_or_none()


async def get_user_by_id(user_id: str) -> UserDB | None:
    """按主键 ID 查询用户。"""
    factory = get_session_factory()
    async with factory() as session:
        return await session.get(UserDB, user_id)


async def get_user_by_username(username: str) -> UserDB | None:
    """按用户名查询用户。"""
    factory = get_session_factory()
    async with factory() as session:
        result = await session.execute(select(UserDB).where(UserDB.username == username))
        return result.scalar_one_or_none()


async def create_user(
    email: str,
    password_hash: str,
    username: str | None = None,
    is_verified: bool = False,
) -> UserDB:
    """创建新用户，可选择性分配 "member" 角色。

    Args:
        email: 用户的邮箱地址。
        password_hash: 预先哈希后的密码字符串。
        username: 显示名称（默认为邮箱前缀）。
        is_verified: 邮箱是否已验证。

    Returns:
        新创建的 UserDB 实例。

    """
    factory = get_session_factory()
    async with factory() as session:
        user = UserDB(
            id=str(uuid4()),
            email=email,
            username=username or email.split("@")[0],
            password_hash=password_hash,
            is_active=True,
            is_verified=is_verified,
            auth_provider="email",
        )
        session.add(user)
        await session.flush()

        role_result = await session.execute(select(RoleDB).where(RoleDB.name == "member"))
        member_role = role_result.scalar_one_or_none()
        if member_role:
            session.add(UserRoleDB(user_id=user.id, role_id=member_role.id))

        await session.commit()
        await session.refresh(user)
        return user


async def mark_user_verified(user_id: str) -> None:
    """将用户的 verified 标志设为 True。"""
    factory = get_session_factory()
    async with factory() as session:
        user = await session.get(UserDB, user_id)
        if user:
            user.is_verified = True
            await session.commit()


async def touch_last_active(user_id: str) -> None:
    """记录用户的最近活跃时间（登录、刷新或节流后的受保护请求）。

    仅更新 ``last_active_at``，不触碰其它字段；失败由调用方决定是否忽略。
    """
    factory = get_session_factory()
    async with factory() as session:
        user = await session.get(UserDB, user_id)
        if user:
            user.last_active_at = datetime.now(UTC)
            await session.commit()


async def update_password(user_id: str, new_hash: str) -> None:
    """更新用户的密码哈希并重置登录计数器。"""
    factory = get_session_factory()
    async with factory() as session:
        user = await session.get(UserDB, user_id)
        if user:
            user.password_hash = new_hash
            user.failed_login_attempts = 0
            user.locked_until = None
            await session.commit()


async def increment_failed_logins(email: str) -> int:
    """增加某邮箱的失败登录计数；失败 5 次后锁定。

    Returns:
        新的失败尝试次数。

    """
    factory = get_session_factory()
    async with factory() as session:
        result = await session.execute(select(UserDB).where(UserDB.email == email))
        user = result.scalar_one_or_none()
        if not user:
            return 0
        user.failed_login_attempts = (user.failed_login_attempts or 0) + 1
        count = user.failed_login_attempts
        if count >= 5:
            user.locked_until = datetime.now(UTC) + timedelta(minutes=15)
        await session.commit()
        return count


async def reset_failed_logins(email: str) -> None:
    """重置失败登录计数并解锁用户账户。"""
    factory = get_session_factory()
    async with factory() as session:
        result = await session.execute(select(UserDB).where(UserDB.email == email))
        user = result.scalar_one_or_none()
        if user:
            user.failed_login_attempts = 0
            user.locked_until = None
            await session.commit()


async def get_user_roles(user_id: str) -> list[str]:
    """返回分配给用户的角色名称列表。"""
    factory = get_session_factory()
    async with factory() as session:
        stmt = (
            select(RoleDB.name)
            .join(UserRoleDB, RoleDB.id == UserRoleDB.role_id)
            .where(UserRoleDB.user_id == user_id)
        )
        result = await session.execute(stmt)
        return list(result.scalars().all())


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _generate_refresh_token() -> str:
    return secrets.token_urlsafe(32)


async def create_refresh_token(user_id: str, family_id: str | None = None, ttl_days: int = 7) -> tuple[str, str]:
    """为用户生成并存储新的刷新令牌。

    Args:
        user_id: 令牌关联的用户。
        family_id: 用于轮换的令牌族（None 时自动生成）。
        ttl_days: 令牌过期前的天数。

    Returns:
        (plain_token, token_hash) 元组。

    """
    token = _generate_refresh_token()
    token_hash = _hash_token(token)
    family_id = family_id or str(uuid4())

    factory = get_session_factory()
    async with factory() as session:
        obj = RefreshTokenDB(
            id=str(uuid4()),
            user_id=user_id,
            token_hash=token_hash,
            family_id=family_id,
            expires_at=datetime.now(UTC) + timedelta(days=ttl_days),
        )
        session.add(obj)
        await session.commit()
    return token, token_hash


async def consume_refresh_token(token: str) -> tuple[UserDB | None, str | None, int]:
    """校验并消费刷新令牌（轮换）。

    成功时返回 (user, family_id, ttl_days)，失败时返回 (None, None, 0)——
    包括重放攻击，后者会撤销整个令牌族。

    ``ttl_days`` 由被消费记录的 ``expires_at - created_at``（原始生命周期）
    推导，因此调用方可以在轮换时保留 ``remember_me`` 语义（30 天会话仍为 30 天）。
    """
    token_hash = _hash_token(token)
    factory = get_session_factory()
    async with factory() as session:
        result = await session.execute(
            select(RefreshTokenDB).where(RefreshTokenDB.token_hash == token_hash)
        )
        rt = result.scalar_one_or_none()

        if rt is None:
            return None, None, 0

        if rt.revoked_at is not None:
            # 重放攻击——撤销整个 token 家族
            family_result = await session.execute(
                select(RefreshTokenDB).where(RefreshTokenDB.family_id == rt.family_id)
            )
            for row in family_result.scalars().all():
                row.revoked_at = datetime.now(UTC)
            await session.commit()
            return None, None, 0

        expires = rt.expires_at
        if expires.tzinfo is None:
            expires = expires.replace(tzinfo=UTC)
        if expires < datetime.now(UTC):
            return None, None, 0

        created = rt.created_at
        if created.tzinfo is None:
            created = created.replace(tzinfo=UTC)
        ttl_days = max(1, round((expires - created).total_seconds() / 86400))

        # 轮换：撤销已使用的 token，防止复用
        rt.revoked_at = datetime.now(UTC)

        user = await session.get(UserDB, rt.user_id)
        if user is None:
            await session.commit()
            return None, None, 0

        await session.commit()
        return user, rt.family_id, ttl_days


async def revoke_all_user_tokens(user_id: str) -> None:
    """撤销用户的所有有效刷新令牌。"""
    factory = get_session_factory()
    async with factory() as session:
        result = await session.execute(
            select(RefreshTokenDB).where(
                RefreshTokenDB.user_id == user_id,
                RefreshTokenDB.revoked_at.is_(None),
            )
        )
        now = datetime.now(UTC)
        for row in result.scalars().all():
            row.revoked_at = now
        await session.commit()


async def revoke_token_family(family_id: str) -> None:
    """撤销令牌族中的所有令牌（轮换刷新）。"""
    factory = get_session_factory()
    async with factory() as session:
        result = await session.execute(
            select(RefreshTokenDB).where(RefreshTokenDB.family_id == family_id)
        )
        now = datetime.now(UTC)
        for row in result.scalars().all():
            row.revoked_at = now
        await session.commit()
