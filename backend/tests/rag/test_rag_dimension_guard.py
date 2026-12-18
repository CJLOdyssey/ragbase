"""启动期向量维度自检的单元测试。"""

import pytest
import rag.rag_dimension_guard as guard
from rag.rag_embedding import EMBEDDING_DIM


class TestCheckConsistency:
    def test_all_matching_is_clean(self):
        problems, warnings = guard.check_consistency(4000, 4000, 4000)
        assert problems == []
        assert warnings == []

    def test_column_mismatch_is_fatal(self):
        """列宽与配置不一致：典型场景是迁移没跑，必须拒绝启动。"""
        problems, _ = guard.check_consistency(4000, None, 1024)
        assert len(problems) == 1
        assert "alembic upgrade head" in problems[0]

    def test_model_smaller_than_target_only_warns(self):
        problems, warnings = guard.check_consistency(4000, 1024, None)
        assert problems == []
        assert "1024" in warnings[0] and "补零" in warnings[0]

    def test_model_larger_than_target_only_warns(self):
        problems, warnings = guard.check_consistency(4000, 4096, 4000)
        assert problems == []
        assert "截断" in warnings[0]

    def test_dim_over_index_limit_only_warns(self):
        problems, warnings = guard.check_consistency(4096, 4096, 4096)
        assert problems == []
        assert any("顺序扫描" in w for w in warnings)

    def test_unknown_values_are_skipped(self):
        """模型或数据库维度未知时只校验已知项，不误判。"""
        assert guard.check_consistency(4000, None, None) == ([], [])


class TestVerifyEmbeddingDimensions:
    @pytest.mark.asyncio
    async def test_disabled_skips_everything(self, monkeypatch):
        monkeypatch.setattr(guard, "CHECK_ENABLED", False)
        called = False

        async def _boom() -> int | None:
            nonlocal called
            called = True
            return None

        monkeypatch.setattr(guard, "_column_dim", _boom)
        await guard.verify_embedding_dimensions()
        assert called is False

    @pytest.mark.asyncio
    async def test_mismatch_raises(self, monkeypatch):
        monkeypatch.setattr(guard, "CHECK_ENABLED", True)
        monkeypatch.setattr(guard, "_column_dim", _dim(EMBEDDING_DIM + 1))
        monkeypatch.setattr(guard, "_env_provider", lambda: None)
        with pytest.raises(RuntimeError, match="dimension check failed"):
            await guard.verify_embedding_dimensions()

    @pytest.mark.asyncio
    async def test_consistent_config_passes(self, monkeypatch):
        monkeypatch.setattr(guard, "CHECK_ENABLED", True)
        monkeypatch.setattr(guard, "_column_dim", _dim(EMBEDDING_DIM))
        monkeypatch.setattr(guard, "_env_provider", lambda: None)
        await guard.verify_embedding_dimensions()

    @pytest.mark.asyncio
    async def test_db_unavailable_degrades_to_warning(self, monkeypatch):
        """数据库读不到列宽时不阻断启动（init_db 已单独告警）。"""
        monkeypatch.setattr(guard, "CHECK_ENABLED", True)

        async def _fail() -> int | None:
            raise RuntimeError("db down")

        monkeypatch.setattr(guard, "_column_dim", _fail)
        monkeypatch.setattr(guard, "_env_provider", lambda: None)
        await guard.verify_embedding_dimensions()

    @pytest.mark.asyncio
    async def test_model_probe_failure_degrades_to_warning(self, monkeypatch):
        class _Provider:
            def probe_native_dim(self) -> int:
                raise RuntimeError("network down")

        monkeypatch.setattr(guard, "CHECK_ENABLED", True)
        monkeypatch.setattr(guard, "_column_dim", _dim(EMBEDDING_DIM))
        monkeypatch.setattr(guard, "_env_provider", lambda: _Provider())
        await guard.verify_embedding_dimensions()


def _dim(value: int):
    async def _impl() -> int | None:
        return value

    return _impl
