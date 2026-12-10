"""可观测性调试路由测试（backend/observability/router.py）。"""

from unittest.mock import MagicMock, patch

import pytest


@pytest.fixture
def mock_store():
    """伪 EventStore，其查询方法返回确定性的载荷。"""
    store = MagicMock()
    store.recent.return_value = [{"trace_id": "t1", "level": "INFO"}]
    store.stats.return_value = {"by_level": {"INFO": 1}, "errors": 0}
    store.recent_errors.return_value = []
    store.count.return_value = 0
    store.self_check.return_value = {
        "queue_size": 0,
        "write_errors": 0,
        "disk_errors": 0,
        "disk_free_mb": 100,
        "disk_min_free_mb": 100,
        "writer_alive": True,
        "closed": False,
        "last_heartbeat": 0,
        "db_path": ":memory:",
    }
    return store


class TestDebugRouter:
    @patch("observability.router.guard_health")
    @patch("observability.router.get_store")
    def test_debug_health_endpoint(self, mock_get_store, mock_guard, mock_store, client):
        # startup_guard 是进程级全局状态：xdist 并行时同进程的其他用例可能已
        # record_crash，导致 status 变成 degraded。这里显式固定为「未崩溃」。
        mock_guard.return_value = {"status": "ok", "crashed": False, "started_at": 0}
        mock_get_store.return_value = mock_store
        resp = client.get("/api/debug/health")
        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "ok"
        assert data["events_stored"] == 0
        assert "startup" in data
        assert "write_errors" in data

    @patch("observability.router.guard_health")
    @patch("observability.router.get_store")
    def test_debug_health_reports_degraded_when_crashed(
        self, mock_get_store, mock_guard, mock_store, client
    ):
        """启动守卫报告崩溃时，健康状态必须降级为 degraded。"""
        mock_guard.return_value = {"status": "ok", "crashed": True, "started_at": 0}
        mock_get_store.return_value = mock_store
        resp = client.get("/api/debug/health")
        assert resp.status_code == 200
        assert resp.json()["status"] == "degraded"

    @patch("observability.router.get_store")
    def test_debug_events_endpoint(self, mock_get_store, mock_store, client):
        mock_get_store.return_value = mock_store
        resp = client.get("/api/debug/events")
        assert resp.status_code == 200
        data = resp.json()
        assert data["events"] == [{"trace_id": "t1", "level": "INFO"}]
        assert data["total"] == 1

    @patch("observability.router.get_store")
    def test_debug_stats_endpoint(self, mock_get_store, mock_store, client):
        mock_get_store.return_value = mock_store
        resp = client.get("/api/debug/stats")
        assert resp.status_code == 200
        assert resp.json()["by_level"] == {"INFO": 1}

    @patch("observability.router.recent_errors_report", return_value=[])
    def test_debug_errors_endpoint(self, mock_report, client):
        resp = client.get("/api/debug/errors")
        assert resp.status_code == 200
        assert resp.json() == {"reports": []}
        mock_report.assert_called_once()

    def test_debug_circuit_breakers_endpoint(self, client):
        resp = client.get("/api/debug/circuit-breakers")
        assert resp.status_code == 200
        data = resp.json()
        assert "circuit_breakers" in data
        assert len(data["circuit_breakers"]) >= 1
