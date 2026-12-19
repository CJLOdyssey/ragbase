"""用户管理优化后的接口契约测试。

覆盖：
- 全量 KPI 聚合（不再依赖当前页角色统计）；
- 角色/状态筛选、活跃时间排序；
- 创建账号（三选一角色 + 临时密码）、重置密码、删除保护。
"""

import bcrypt
import pytest
from core.infra.database import (
    get_session_factory,
)
from fastapi.testclient import TestClient
from orm import (
    KnowledgeBaseDB,
    RoleDB,
    UserDB,
    UserRoleDB,
)
from repository.auth import create_refresh_token
from sqlalchemy import select

pytestmark = pytest.mark.unit


async def _create_user(
    user_id: str, email: str, is_active: bool = True, password: str = "pass123"
) -> None:
    factory = get_session_factory()
    async with factory() as session:
        session.add(
            UserDB(
                id=user_id,
                username=user_id,
                email=email,
                password_hash=bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode(),
                is_active=is_active,
                is_verified=True,
            )
        )
        await session.commit()


async def _assign_role(user_id: str, role_name: str) -> None:
    factory = get_session_factory()
    async with factory() as session:
        role = (
            await session.execute(select(RoleDB).where(RoleDB.name == role_name))
        ).scalar_one()
        session.add(UserRoleDB(user_id=user_id, role_id=role.id))
        await session.commit()


class TestUserStats:
    async def test_stats_are_global_and_role_aware(self, client: TestClient):
        await _create_user("stats-admin", "stats-admin@test.com")
        await _assign_role("stats-admin", "admin")
        await _create_user("stats-auditor", "stats-auditor@test.com")
        await _assign_role("stats-auditor", "auditor")
        await _create_user("stats-member", "stats-member@test.com")
        await _assign_role("stats-member", "member")
        await _create_user("stats-off", "stats-off@test.com", is_active=False)

        resp = client.get("/api/admin/users/stats")
        assert resp.status_code == 200
        stats = resp.json()

        # 管理员数必须 ≥1；统计值来自全量而不是当前页。
        assert stats["admin"] >= 1
        assert stats["auditor"] >= 1
        assert stats["member"] >= 1
        assert stats["total"] >= 4
        assert stats["active"] + stats["inactive"] == stats["total"]

        # KPI 与列表 total 同源：任意分页数字一致。
        listed = client.get("/api/admin/users", params={"page_size": 100}).json()
        assert listed["total"] == stats["total"]
        page2 = client.get(
            "/api/admin/users", params={"page": 2, "page_size": 20}
        ).json()
        assert page2["total"] == stats["total"]

    async def test_stats_reflect_search_filter_only_in_list(self, client: TestClient):
        """KPI 是全局口径，不因搜索词改变。"""
        before = client.get("/api/admin/users/stats").json()
        client.get("/api/admin/users", params={"search": "no-such-user-xyz"})
        after = client.get("/api/admin/users/stats").json()
        assert before == after


class TestListFilters:
    async def test_filter_by_role(self, client: TestClient):
        await _create_user("filter-auditor", "filter-auditor@test.com")
        await _assign_role("filter-auditor", "auditor")
        await _create_user("filter-member", "filter-member@test.com")
        await _assign_role("filter-member", "member")

        resp = client.get("/api/admin/users", params={"role": "auditor"})
        assert resp.status_code == 200
        emails = [u["email"] for u in resp.json()["users"]]
        assert "filter-auditor@test.com" in emails
        assert "filter-member@test.com" not in emails

    async def test_filter_by_status(self, client: TestClient):
        await _create_user("filter-off", "filter-off@test.com", is_active=False)
        resp = client.get("/api/admin/users", params={"status": "inactive"})
        assert resp.status_code == 200
        emails = [u["email"] for u in resp.json()["users"]]
        assert "filter-off@test.com" in emails

    async def test_sort_by_last_active(self, client: TestClient):
        from datetime import UTC, datetime, timedelta

        await _create_user("active-old", "active-old@test.com")
        await _create_user("active-new", "active-new@test.com")
        factory = get_session_factory()
        async with factory() as session:
            old = await session.get(UserDB, "active-old")
            new = await session.get(UserDB, "active-new")
            old.last_active_at = datetime.now(UTC) - timedelta(days=10)
            new.last_active_at = datetime.now(UTC)
            await session.commit()

        resp = client.get(
            "/api/admin/users",
            params={"sort_by": "last_active", "sort_order": "desc", "page_size": 100},
        )
        assert resp.status_code == 200
        users = resp.json()["users"]
        assert users[0]["email"] == "active-new@test.com"
        assert users[0]["lastActiveAt"] is not None
        # 从未活跃的账号排在最后，不会被当成「最近活跃」。
        assert users[-1]["lastActiveAt"] is None


class TestCreateUser:
    async def test_create_auditor_returns_temp_password(self, client: TestClient):
        resp = client.post(
            "/api/admin/users",
            json={
                "email": "new-auditor@test.com",
                "name": "审计小王",
                "role": "auditor",
            },
        )
        assert resp.status_code == 201
        body = resp.json()
        assert body["user"]["role"] == "auditor"
        assert body["user"]["isActive"] is True
        temp = body["temporaryPassword"]
        assert len(temp) >= 8
        assert any(c.isupper() for c in temp)
        assert any(c.islower() for c in temp)
        assert any(c.isdigit() for c in temp)
        assert any(not c.isalnum() for c in temp)

        listed = client.get(
            "/api/admin/users", params={"search": "new-auditor", "role": "auditor"}
        ).json()
        assert listed["total"] == 1
        assert listed["users"][0]["lastActiveAt"] is None

        factory = get_session_factory()
        async with factory() as session:
            user = await session.get(UserDB, body["user"]["userId"])
            assert user is not None and user.is_verified is True
            assert bcrypt.checkpw(temp.encode(), user.password_hash.encode())

    async def test_create_member_derives_username_from_email(self, client: TestClient):
        resp = client.post(
            "/api/admin/users",
            json={"email": "plain.user@test.com", "role": "member"},
        )
        assert resp.status_code == 201
        assert resp.json()["user"]["name"] == "plain.user"

    async def test_duplicate_email_conflict(self, client: TestClient):
        await _create_user("dup", "dup@test.com")
        resp = client.post(
            "/api/admin/users",
            json={"email": "dup@test.com", "role": "member"},
        )
        assert resp.status_code == 409
        assert resp.json()["detail"]["error"]["code"] == "AUTH_004"

    async def test_invalid_role_rejected(self, client: TestClient):
        resp = client.post(
            "/api/admin/users",
            json={"email": "bad-role@test.com", "role": "owner"},
        )
        assert resp.status_code == 422


class TestRoleEditing:
    async def test_member_to_auditor_and_back(self, client: TestClient):
        await _create_user("role-aud", "role-aud@test.com")
        await _assign_role("role-aud", "member")

        resp = client.put("/api/admin/users/role-aud/role", json={"role": "auditor"})
        assert resp.status_code == 200
        assert resp.json()["role"] == "auditor"

        # 编辑 auditor 不应被默认提成 admin；显式选择 member 才降级。
        resp = client.put("/api/admin/users/role-aud/role", json={"role": "member"})
        assert resp.status_code == 200
        assert resp.json()["role"] == "member"


class TestResetPassword:
    async def test_reset_password_returns_temp_and_revokes_tokens(
        self, client: TestClient
    ):
        await _create_user("reset-target", "reset@test.com")
        token, _ = await create_refresh_token("reset-target")

        resp = client.post("/api/admin/users/reset-target/reset-password")
        assert resp.status_code == 200
        temp = resp.json()["temporaryPassword"]
        assert len(temp) >= 8

        factory = get_session_factory()
        async with factory() as session:
            user = await session.get(UserDB, "reset-target")
            assert bcrypt.checkpw(temp.encode(), user.password_hash.encode())

        # 旧 refresh token 在同一事务里被撤销：重置密码即终止既有会话。
        from orm import RefreshTokenDB

        async with factory() as session:
            row = (
                await session.execute(
                    select(RefreshTokenDB).where(RefreshTokenDB.user_id == "reset-target")
                )
            ).scalar_one()
            assert row.revoked_at is not None

    async def test_cannot_reset_self(self, client: TestClient):
        resp = client.post("/api/admin/users/admin-login/reset-password")
        assert resp.status_code == 400
        assert resp.json()["detail"]["error"]["code"] == "USER_003"


class TestDeleteUser:
    async def test_delete_empty_account(self, client: TestClient):
        await _create_user("delete-me", "delete-me@test.com")
        resp = client.delete("/api/admin/users/delete-me")
        assert resp.status_code == 200
        assert resp.json()["deleted"] is True

        factory = get_session_factory()
        async with factory() as session:
            assert await session.get(UserDB, "delete-me") is None
            roles = (
                await session.execute(
                    select(UserRoleDB).where(UserRoleDB.user_id == "delete-me")
                )
            ).scalars().all()
            assert roles == []

    async def test_delete_blocked_when_user_owns_data(self, client: TestClient):
        await _create_user("owner", "owner@test.com")
        factory = get_session_factory()
        async with factory() as session:
            session.add(KnowledgeBaseDB(user_id="owner", name="毕业设计知识库", description=""))
            await session.commit()

        resp = client.delete("/api/admin/users/owner")
        assert resp.status_code == 409
        assert resp.json()["detail"]["error"]["code"] == "USER_004"

    async def test_cannot_delete_self(self, client: TestClient):
        resp = client.delete("/api/admin/users/admin-login")
        assert resp.status_code == 400
        assert resp.json()["detail"]["error"]["code"] == "USER_003"


class TestBatchDeleteUser:
    async def test_batch_delete_reports_per_id_results(self, client: TestClient):
        await _create_user("batch-ok", "batch-ok@test.com")
        await _create_user("batch-owned", "batch-owned@test.com")
        await _create_user("batch-third", "batch-third@test.com")
        factory = get_session_factory()
        async with factory() as session:
            session.add(
                KnowledgeBaseDB(user_id="batch-owned", name="有数据的账号", description="")
            )
            await session.commit()

        resp = client.post(
            "/api/admin/users/batch-delete",
            json={
                "ids": [
                    "batch-ok",
                    "batch-owned",
                    "admin-login",
                    "batch-third",
                    "batch-ok",
                ]
            },
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["deleted"] == ["batch-ok", "batch-third"]
        assert [(item["userId"], item["code"]) for item in body["failed"]] == [
            ("batch-owned", "USER_004"),
            ("admin-login", "USER_003"),
        ]

        async with factory() as session:
            assert await session.get(UserDB, "batch-ok") is None
            assert await session.get(UserDB, "batch-third") is None
            assert await session.get(UserDB, "batch-owned") is not None

    async def test_batch_delete_rejects_empty_ids(self, client: TestClient):
        resp = client.post("/api/admin/users/batch-delete", json={"ids": []})
        assert resp.status_code == 422


class TestLastActive:
    async def test_login_updates_last_active(self, client: TestClient):
        """管理员登录后，列表能读到最近活跃时间。"""
        resp = client.get("/api/admin/users", params={"search": "admin@test.com"})
        users = resp.json()["users"]
        assert users and users[0]["lastActiveAt"] is not None


class TestAuditorAccess:
    async def test_auditor_can_read_audit_data_member_cannot(
        self, client: TestClient
    ):
        """验收口径 3：auditor 能进入检索记录与质量监控，member 被 403 拦截。"""
        from auth.auth_jwt import AUTH_SECRET, create_token

        await _create_user("access-auditor", "access-auditor@test.com")
        await _assign_role("access-auditor", "auditor")
        await _create_user("access-member", "access-member@test.com")
        await _assign_role("access-member", "member")

        def headers_for(user_id: str) -> dict[str, str]:
            token = create_token(user_id, AUTH_SECRET, ttl=900)
            return {"Authorization": f"Bearer {token}"}

        # retrieval-logs / monitoring 路由均要求 admin 或 auditor。
        aud_logs = client.get(
            "/api/retrieval-logs", headers=headers_for("access-auditor")
        )
        assert aud_logs.status_code == 200

        aud_monitor = client.get(
            "/api/monitoring/settings", headers=headers_for("access-auditor")
        )
        assert aud_monitor.status_code == 200

        member_logs = client.get(
            "/api/retrieval-logs", headers=headers_for("access-member")
        )
        assert member_logs.status_code == 403

        member_monitor = client.get(
            "/api/monitoring/settings", headers=headers_for("access-member")
        )
        assert member_monitor.status_code == 403

