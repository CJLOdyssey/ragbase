"""基准测试：WebSocket 并发连接与消息吞吐量。"""

from __future__ import annotations

import asyncio
import json
import os
import time

import pytest
import websockets
from tests.conftest import Api


def _clear_limits():
    """直连后端实际使用的 Redis（db0）清限流键，不依赖 docker 容器。"""
    try:
        import redis

        url = (
            os.environ.get("RAGBASE_TEST_REDIS_URL")
            or os.environ.get("REDIS_URL")
            or "redis://127.0.0.1:6380/0"
        )
        client = redis.Redis.from_url(url, socket_timeout=3)
        for pattern in ("ratelimit:*", "auth:*"):
            for key in client.scan_iter(pattern):
                client.delete(key)
    except Exception:
        pass

# benchmark + integration：需真实运行的后端，CI/本地无后端时自动跳过
pytestmark = [pytest.mark.benchmark, pytest.mark.integration]

WS_BASE = os.environ.get("BENCH_WS_URL", "ws://localhost:8081")


class TestWebSocketConcurrency:
    """验证 WebSocket 能处理多个并发连接。"""

    CONCURRENT_CLIENTS = 10

    def test_concurrent_ws_connections(self, api: Api):
        """建立 N 个并发 WS 连接并验证它们都收到状态消息。"""
        _clear_limits()
        # 创建 N 个 run
        run_ids = []
        for i in range(self.CONCURRENT_CLIENTS):
            r = api.post("/api/sessions", json={"title": f"ws-bench-{i}"})
            assert r.status_code == 201, r.text
            sid = r.json()["id"]
            r = api.post("/api/runs", json={"requirement": f"test {i}", "session_id": sid})
            if r.status_code != 201:
                continue  # 创建 run 失败时跳过（未配置 LLM 密钥）
            run_ids.append(r.json()["run_id"])

        if len(run_ids) < 2:
            pytest.skip("Need at least 2 runs for concurrency test")

        async def _connect_and_verify(run_id: str) -> float:
            """连接到 WS，测量收到第一条消息的时间。"""
            uri = f"{WS_BASE}/ws/runs/{run_id}"
            t0 = time.monotonic()
            async with websockets.connect(uri) as ws:
                msg = await asyncio.wait_for(ws.recv(), timeout=5.0)
                elapsed = time.monotonic() - t0
                data = json.loads(msg)
                assert data["type"] == "status"
                assert data["status"] == "connected"
            return elapsed

        async def _run_all():
            tasks = [_connect_and_verify(rid) for rid in run_ids]
            results = await asyncio.gather(*tasks, return_exceptions=True)
            times = [r for r in results if isinstance(r, float)]
            errors = [r for r in results if isinstance(r, Exception)]
            return times, errors

        times, errors = asyncio.run(_run_all())

        assert len(errors) == 0, f"{len(errors)} connections failed: {errors[:3]}"
        assert len(times) == len(run_ids), f"Expected {len(run_ids)} connections, got {len(times)}"

        p50 = sorted(times)[len(times) // 2]
        p99 = sorted(times)[int(len(times) * 0.99)]
        print(f"\nWS Concurrency ({len(times)} clients): p50={p50*1000:.1f}ms p99={p99*1000:.1f}ms")

    def test_ws_message_throughput(self, api: Api):
        """单个 WS 连接——测量持续消息接收速率。"""
        _clear_limits()
        r = api.post("/api/sessions", json={"title": "ws-throughput"})
        assert r.status_code == 201, r.text
        sid = r.json()["id"]
        r = api.post("/api/runs", json={"requirement": "throughput test", "session_id": sid})
        if r.status_code != 201:
            pytest.skip("Run creation failed (no LLM key)")
        run_id = r.json()["run_id"]

        async def _measure():
            uri = f"{WS_BASE}/ws/runs/{run_id}"
            msg_count = 0
            t0 = time.monotonic()
            async with websockets.connect(uri) as ws:
                try:
                    while True:
                        await asyncio.wait_for(ws.recv(), timeout=3.0)
                        msg_count += 1
                except (TimeoutError, websockets.ConnectionClosed):
                    pass
            elapsed = time.monotonic() - t0
            return msg_count, elapsed

        msg_count, elapsed = asyncio.run(_measure())
        rate = msg_count / elapsed if elapsed > 0 else 0
        print(f"\nWS Throughput: {msg_count} messages in {elapsed:.1f}s ({rate:.1f} msg/s)")
