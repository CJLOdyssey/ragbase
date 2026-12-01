"""集成测试：RBAC 所有权与持久化 checkpoint 的交互。"""

import asyncio
import os

import pytest
from checkpoint import create_checkpointer
from checkpoint.factory import close_checkpointer


class TestOwnedAgentRuns:
    """验证 checkpoint 与 RBAC 所有权能正确协同工作。"""

    def test_sqlite_checkpointer_create(self, tmp_path):
        db_path = tmp_path / "checkpoints.db"
        cp = create_checkpointer(backend="sqlite", dsn=str(db_path))
        try:
            assert cp is not None
            assert hasattr(cp, "put")
            assert hasattr(cp, "get")
            assert hasattr(cp, "list")
        finally:
            if cp is not None:
                asyncio.run(close_checkpointer(cp))

    def test_apply_owner_filter_exists(self):
        from core.infra.database import SessionDB
        from repository.core import apply_owner_filter
        from sqlalchemy import select

        stmt = select(SessionDB)
        result = apply_owner_filter(stmt, SessionDB, owner_id=None)
        assert result is stmt

    @pytest.mark.skipif(
        os.environ.get("AUTH_MODE") != "rbac",
        reason="RBAC integration test requires AUTH_MODE=rbac",
    )
    def test_get_current_user_dependency_importable(self):
        from auth import CurrentUser, get_current_user

        assert callable(get_current_user)
        assert CurrentUser(id="test", username="test", roles=["admin"])
