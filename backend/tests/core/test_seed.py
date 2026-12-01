"""数据库种子数据测试（backend/core/seed.py）。"""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from core.seed import resolve_admin_password, seed_default_roles_and_admin

# =============================================================================
# resolve_admin_password
# =============================================================================


class TestResolveAdminPassword:
    def test_env_set_wins_in_any_environment(self, monkeypatch):
        monkeypatch.setenv("SEED_ADMIN_PASSWORD", "S3cureProdPass!")
        monkeypatch.setenv("RAGBASE_ENV", "production")
        assert resolve_admin_password() == "S3cureProdPass!"

    def test_production_without_env_raises(self, monkeypatch):
        monkeypatch.delenv("SEED_ADMIN_PASSWORD", raising=False)
        monkeypatch.setenv("RAGBASE_ENV", "production")
        with pytest.raises(RuntimeError, match="SEED_ADMIN_PASSWORD"):
            resolve_admin_password()

    def test_dev_without_env_uses_default(self, monkeypatch):
        monkeypatch.delenv("SEED_ADMIN_PASSWORD", raising=False)
        monkeypatch.setenv("RAGBASE_ENV", "development")
        assert resolve_admin_password() == "admin123"

    def test_env_unset_defaults_to_development(self, monkeypatch):
        monkeypatch.delenv("SEED_ADMIN_PASSWORD", raising=False)
        monkeypatch.delenv("RAGBASE_ENV", raising=False)
        assert resolve_admin_password() == "admin123"


# =============================================================================
# seed_default_roles_and_admin
# =============================================================================


def _make_mock_role_result(existing_names: list[str]) -> MagicMock:
    """返回一个 mock，仅对 existing_names 中的名称返回角色行。"""
    result = MagicMock()
    row = MagicMock()
    if len(existing_names) > 0:
        row.name = existing_names[0]
    result.scalar_one_or_none.return_value = row if existing_names else None
    return result


class TestSeedDefaultRolesAndAdmin:
    @pytest.mark.asyncio
    async def test_creates_roles_and_admin_when_empty(self):
        """当角色/用户均不存在时，两者都会被创建。"""
        mock_session = AsyncMock()
        mock_factory = MagicMock(return_value=MagicMock(__aenter__=AsyncMock(return_value=mock_session), __aexit__=AsyncMock()))

        # 所有 select 均返回空结果
        mock_session.execute.return_value = MagicMock(scalar_one_or_none=MagicMock(return_value=None))

        with (
            patch("core.seed.get_session_factory", return_value=mock_factory),
            patch("core.seed.select", side_effect=lambda *a: MagicMock()),
            patch("bcrypt.hashpw", return_value=b"$2b$12$hashedpassword"),
            patch("bcrypt.gensalt", return_value=b"$2b$12$globalsalt"),
        ):
            await seed_default_roles_and_admin()

        # 应新增 admin 角色、member 角色和管理员用户
        assert mock_session.add.call_count >= 3
        assert mock_session.commit.call_count >= 2

    @pytest.mark.asyncio
    async def test_idempotent_when_roles_and_admin_exist(self):
        """当角色和管理员用户已存在时，不再新增任何内容。"""
        mock_session = AsyncMock()
        mock_factory = MagicMock(return_value=MagicMock(__aenter__=AsyncMock(return_value=mock_session), __aexit__=AsyncMock()))

        # 模拟 admin 角色、member 角色与管理员用户均已存在
        existing_role = MagicMock()
        existing_role.name = "admin"
        mock_session.execute.return_value = MagicMock(scalar_one_or_none=MagicMock(return_value=existing_role))

        with (
            patch("core.seed.get_session_factory", return_value=mock_factory),
            patch("core.seed.select", side_effect=lambda *a: MagicMock()),
        ):
            await seed_default_roles_and_admin()

        # 不产生新增（角色与用户均已存在）
        mock_session.add.assert_not_called()
        assert mock_session.commit.call_count >= 1

    @pytest.mark.asyncio
    async def test_creates_admin_user_when_roles_exist_but_user_missing(self):
        """角色存在但管理员用户不存在——用户会被创建。"""
        mock_session = AsyncMock()
        mock_factory = MagicMock(return_value=MagicMock(__aenter__=AsyncMock(return_value=mock_session), __aexit__=AsyncMock()))

        existing_role = MagicMock()
        existing_role.name = "admin"
        existing_role.id = 42

        # 前两次 execute 调用：admin 角色存在、member 角色存在
        # 第三次调用：管理员用户不存在
        # 第四次调用：查询 admin 角色用于外键绑定
        mock_session.execute.side_effect = [
            MagicMock(scalar_one_or_none=MagicMock(return_value=existing_role)),  # admin 角色
            MagicMock(scalar_one_or_none=MagicMock(return_value=existing_role)),  # member 角色
            MagicMock(scalar_one_or_none=MagicMock(return_value=existing_role)),  # auditor 角色
            MagicMock(scalar_one_or_none=MagicMock(return_value=None)),  # 管理员用户（不存在）
            MagicMock(scalar_one_or_none=MagicMock(return_value=existing_role)),  # 用于外键的 admin 角色
        ]

        with (
            patch("core.seed.get_session_factory", return_value=mock_factory),
            patch("core.seed.select", side_effect=lambda *a: MagicMock()),
            patch("bcrypt.hashpw", return_value=b"$2b$12$hashed"),
            patch("bcrypt.gensalt", return_value=b"$2b$12$salt"),
        ):
            await seed_default_roles_and_admin()

        # 新增了管理员用户与 UserRoleDB 关联
        add_calls = mock_session.add.call_args_list
        assert len(add_calls) >= 2  # 用户 + 用户角色

    @pytest.mark.asyncio
    async def test_uses_seed_admin_password_env_when_set(self, monkeypatch):
        """管理员密码来自 SEED_ADMIN_PASSWORD 环境变量，而非硬编码默认值。"""
        monkeypatch.setenv("SEED_ADMIN_PASSWORD", "S3cureProdPass!")
        mock_session = AsyncMock()
        mock_factory = MagicMock(return_value=MagicMock(__aenter__=AsyncMock(return_value=mock_session), __aexit__=AsyncMock()))

        # admin 角色存在、member 角色存在、管理员用户缺失、查询 admin 角色用于外键
        existing_role = MagicMock()
        existing_role.name = "admin"
        existing_role.id = 42
        mock_session.execute.side_effect = [
            MagicMock(scalar_one_or_none=MagicMock(return_value=existing_role)),
            MagicMock(scalar_one_or_none=MagicMock(return_value=existing_role)),
            MagicMock(scalar_one_or_none=MagicMock(return_value=existing_role)),
            MagicMock(scalar_one_or_none=MagicMock(return_value=None)),
            MagicMock(scalar_one_or_none=MagicMock(return_value=existing_role)),
        ]

        hashed = b"$2b$12$envpassword"
        with (
            patch("core.seed.get_session_factory", return_value=mock_factory),
            patch("core.seed.select", side_effect=lambda *a: MagicMock()),
            patch("bcrypt.hashpw", return_value=hashed) as mock_hashpw,
            patch("bcrypt.gensalt", return_value=b"$2b$12$salt"),
        ):
            await seed_default_roles_and_admin()

        mock_hashpw.assert_called_once_with(b"S3cureProdPass!", b"$2b$12$salt")

    @pytest.mark.asyncio
    async def test_defaults_to_admin123_when_env_unset(self, monkeypatch):
        """未设置 SEED_ADMIN_PASSWORD 时，使用开发默认值 admin123。"""
        monkeypatch.delenv("SEED_ADMIN_PASSWORD", raising=False)
        mock_session = AsyncMock()
        mock_factory = MagicMock(return_value=MagicMock(__aenter__=AsyncMock(return_value=mock_session), __aexit__=AsyncMock()))

        existing_role = MagicMock()
        existing_role.name = "admin"
        existing_role.id = 42
        mock_session.execute.side_effect = [
            MagicMock(scalar_one_or_none=MagicMock(return_value=existing_role)),
            MagicMock(scalar_one_or_none=MagicMock(return_value=existing_role)),
            MagicMock(scalar_one_or_none=MagicMock(return_value=existing_role)),
            MagicMock(scalar_one_or_none=MagicMock(return_value=None)),
            MagicMock(scalar_one_or_none=MagicMock(return_value=existing_role)),
        ]

        with (
            patch("core.seed.get_session_factory", return_value=mock_factory),
            patch("core.seed.select", side_effect=lambda *a: MagicMock()),
            patch("bcrypt.hashpw", return_value=b"$2b$12$default") as mock_hashpw,
            patch("bcrypt.gensalt", return_value=b"$2b$12$salt"),
        ):
            await seed_default_roles_and_admin()

        mock_hashpw.assert_called_once_with(b"admin123", b"$2b$12$salt")

    @pytest.mark.asyncio
    async def test_no_role_fk_when_admin_role_not_found(self):
        """创建后管理员角色不存在——用户会在没有外键关联的情况下被添加。"""
        mock_session = AsyncMock()
        mock_factory = MagicMock(return_value=MagicMock(__aenter__=AsyncMock(return_value=mock_session), __aexit__=AsyncMock()))

        # admin 角色不存在 → 已创建；member 角色不存在 → 已创建
        # 管理员用户不存在 → 已创建；查询 admin 角色返回 None
        mock_session.execute.side_effect = [
            MagicMock(scalar_one_or_none=MagicMock(return_value=None)),  # admin 角色
            MagicMock(scalar_one_or_none=MagicMock(return_value=None)),  # member 角色
            MagicMock(scalar_one_or_none=MagicMock(return_value=None)),  # auditor 角色
            MagicMock(scalar_one_or_none=MagicMock(return_value=None)),  # 管理员用户
            MagicMock(scalar_one_or_none=MagicMock(return_value=None)),  # 用于外键的 admin 角色（未查到）
        ]

        with (
            patch("core.seed.get_session_factory", return_value=mock_factory),
            patch("core.seed.select", side_effect=lambda *a: MagicMock()),
            patch("bcrypt.hashpw", return_value=b"$2b$12$hashed"),
            patch("bcrypt.gensalt", return_value=b"$2b$12$salt"),
        ):
            await seed_default_roles_and_admin()

        # 已新增角色和用户，但没有 UserRoleDB 关联（admin_role_db 为 None）
        add_calls = mock_session.add.call_args_list
        assert len(add_calls) == 4  # admin 角色 + member 角色 + auditor 角色 + 用户
        from orm.auth import UserRoleDB

        for call in add_calls:
            assert not isinstance(call[0][0], UserRoleDB)
