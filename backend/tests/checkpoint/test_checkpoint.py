"""backend/checkpoint/ 工厂的单元测试。"""

from unittest.mock import patch


class TestCheckpointerFactoryCore:
    @patch("checkpoint.factory.MemorySaver")
    def test_memory_backend(self, mock_memory):
        from checkpoint.factory import create_checkpointer

        result = create_checkpointer(backend="memory")
        mock_memory.assert_called_once()
        assert result == mock_memory.return_value

    @patch("checkpoint.factory.os.environ", {"CHECKPOINTER_BACKEND": "memory"})
    @patch("checkpoint.factory.MemorySaver")
    def test_memory_backend_from_env(self, mock_memory):
        from checkpoint.factory import create_checkpointer

        create_checkpointer()
        mock_memory.assert_called_once()

    def test_resolve_backend_defaults(self):
        from checkpoint.factory import _resolve_backend

        with patch("checkpoint.factory.os.environ", {}):
            backend, dsn = _resolve_backend(None, None)
            assert backend == "sqlite"
            assert dsn is None

    def test_resolve_backend_from_env(self):
        from checkpoint.factory import _resolve_backend

        env = {"CHECKPOINTER_BACKEND": "memory", "CHECKPOINTER_DSN": "/data/cp.db"}
        with patch("checkpoint.factory.os.environ", env):
            backend, dsn = _resolve_backend(None, None)
            assert backend == "memory"
            assert dsn == "/data/cp.db"

    def test_resolve_backend_explicit_overrides_env(self):
        from checkpoint.factory import _resolve_backend

        env = {"CHECKPOINTER_BACKEND": "memory", "CHECKPOINTER_DSN": "/data/cp.db"}
        with patch("checkpoint.factory.os.environ", env):
            backend, dsn = _resolve_backend("postgres", "pg://local")
            assert backend == "postgres"
            assert dsn == "pg://local"
