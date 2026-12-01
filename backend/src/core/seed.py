"""默认数据播种 —— 角色与管理员用户初始化。"""

import os

from orm import RoleDB, UserDB, UserRoleDB
from sqlalchemy import select

from core.infra.database import get_session_factory
from core.infra.logging_config import get_logger

logger = get_logger(__name__)

# 引导管理员密码：仅用于开发/测试，生产环境必须通过环境变量注入。
DEFAULT_ADMIN_PASSWORD = "admin123"
ADMIN_PASSWORD_ENV = "SEED_ADMIN_PASSWORD"
ENVIRONMENT_ENV = "RAGBASE_ENV"


def resolve_admin_password() -> str:
    """管理员初始化密码，按环境执行相应策略。

    - 设置了 SEED_ADMIN_PASSWORD → 使用它（任何环境）。
    - RAGBASE_ENV=production 但未设置 → 直接报错：绝不把开发环境的
      默认管理员密码带到生产环境（CWE-798 / 12-factor 配置）。
    - 其他情况（开发/测试）→ 使用文档记载的默认值并给出警告。
    """
    password = os.environ.get(ADMIN_PASSWORD_ENV)
    if password:
        return password
    if os.environ.get(ENVIRONMENT_ENV, "development") == "production":
        raise RuntimeError(
            f"{ENVIRONMENT_ENV}=production requires {ADMIN_PASSWORD_ENV} to be "
            "set (refusing to seed the admin user with the dev default password)."
        )
    logger.warning(
        "%s not set — using the development default admin password "
        "(dev/test only; production must inject it)",
        ADMIN_PASSWORD_ENV,
    )
    return DEFAULT_ADMIN_PASSWORD


async def seed_default_roles_and_admin() -> None:
    """若不存在则创建默认角色（admin、auditor、member）和管理员用户。"""
    import asyncio

    import bcrypt

    async def _hash_password(password: str) -> str:
        # bcrypt 是 CPU 密集操作（约 100-250ms）——放到事件循环之外执行。
        return await asyncio.to_thread(
            lambda: bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()
        )

    factory = get_session_factory()
    async with factory() as session:
        admin_role = await session.execute(select(RoleDB).where(RoleDB.name == "admin"))
        if not admin_role.scalar_one_or_none():
            session.add(RoleDB(name="admin", permissions={"all": True}))
        member_role = await session.execute(select(RoleDB).where(RoleDB.name == "member"))
        if not member_role.scalar_one_or_none():
            session.add(RoleDB(name="member", permissions={"read": True}))
        auditor_role = await session.execute(select(RoleDB).where(RoleDB.name == "auditor"))
        if not auditor_role.scalar_one_or_none():
            session.add(RoleDB(name="auditor", permissions={"audit": True}))
        await session.commit()

    async with factory() as session:
        admin_user = await session.execute(select(UserDB).where(UserDB.username == "admin"))
        if not admin_user.scalar_one_or_none():
            admin_role_db = (
                await session.execute(select(RoleDB).where(RoleDB.name == "admin"))
            ).scalar_one_or_none()
            user = UserDB(
                username="admin",
                email="admin@example.com",
                password_hash=await _hash_password(resolve_admin_password()),
                is_active=True,
                is_verified=True,
            )
            session.add(user)
            await session.flush()
            if admin_role_db:
                session.add(UserRoleDB(user_id=user.id, role_id=admin_role_db.id))
            await session.commit()
