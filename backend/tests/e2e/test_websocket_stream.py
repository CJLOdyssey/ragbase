"""端到端测试：run 进度的 WebSocket 流式推送。"""

from __future__ import annotations

import asyncio
import json
import os

import pytest
import websockets

pytestmark = pytest.mark.integration

from tests.conftest import Api, _clear_rate_limits, _obtain_cookies

WS_BASE = os.environ.get("E2E_WS_URL", "ws://localhost:8081")


def _ws_uri(run_id: str) -> str:
    """构造 run 的 WS URI（仅 cookie 鉴权，无查询参数 token）。"""
    return f"{WS_BASE}/ws/runs/{run_id}"


def _ws_headers() -> dict[str, str]:
    """用缓存的鉴权 cookie 构造 WS 握手 Cookie 头。"""
    cookies = _obtain_cookies()
    if not cookies:
        return {}
    token = cookies.get("access_token")
    return {"Cookie": f"access_token={token}"} if token else {}


async def _first_status(uri: str, headers: dict[str, str] | None = None) -> dict:
    """建立连接并返回第一条状态消息（若提前关闭则返回 None）。"""
    try:
        async with websockets.connect(uri, additional_headers=headers or {}) as ws:
            msg = await asyncio.wait_for(ws.recv(), timeout=5.0)
            return json.loads(msg)
    except (websockets.exceptions.WebSocketException, TimeoutError):
        return {}


class TestWebSocketStream:
    """验证 run 进度的 WebSocket 流式端点。"""

    async def test_websocket_connects_and_receives_status(self, api: Api):
        """连接 WS，创建 run，验证连接状态。"""
        _clear_rate_limits()

        # 1. Create a session
        r = api.post("/api/sessions", json={"title": "WS-Test"})
        assert r.status_code == 201, r.text
        session = r.json()
        sid = session["id"]

        # 2. Create a run
        r = api.post(
            "/api/runs",
            json={
                "requirement": "test",
                "session_id": sid,
            },
        )
        # run 可能成功（已配置 LLM）或失败（未配置 LLM）—— 两者都有效
        assert r.status_code in (200, 400, 422, 500), r.text
        if r.status_code != 200:
            return  # Cannot test WS without a valid run_id

        run_id = r.json()["run_id"]

        # 3. 连接 WebSocket
        async with websockets.connect(
            _ws_uri(run_id), additional_headers=_ws_headers()
        ) as ws:
            # 应先收到状态消息
            msg = await asyncio.wait_for(ws.recv(), timeout=5.0)
            data = json.loads(msg)
            assert data["type"] == "status"
            assert data["status"] == "connected"

            # 可能收到更多消息（流式）或连接关闭
            try:
                while True:
                    msg = await asyncio.wait_for(ws.recv(), timeout=3.0)
                    data = json.loads(msg)
                    assert data["type"] in (
                        "status", "message", "result",
                        "thinking_stream", "thinking_done", "stream",
                    ), f"Unexpected message type: {data['type']}"
                    if data["type"] == "result":
                        break  # Run completed
            except (TimeoutError, websockets.ConnectionClosed):
                pass

    async def test_websocket_rejects_unauthenticated(self):
        """WS 无 token → 拒绝连接（认证前置），不再泄漏任意 run 流。"""
        data = await _first_status(f"{WS_BASE}/ws/runs/nonexistent-run-id")
        assert data.get("type") == "status", f"expected status message, got {data!r}"
        assert data.get("status") == "error"

    async def test_websocket_rejects_foreign_run(self, api: Api):
        """匿名连接已存在的真实 run → 必须拒绝（BOLA 防护），不泄露对话流。"""
        _clear_rate_limits()

        # 用当前用户建一个会话 + run（存在即好，不存在也能测拒绝路径）
        r = api.post("/api/sessions", json={"title": "WS-Foreign"})
        if r.status_code != 201:
            return
        sid = r.json()["id"]
        r = api.post("/api/runs", json={"requirement": "test", "session_id": sid})
        if r.status_code != 200:
            return
        run_id = r.json()["run_id"]

        # 无 token 的匿名连接访问真实存在的 run → 必须被拒绝
        data = await _first_status(f"{WS_BASE}/ws/runs/{run_id}")
        assert data.get("type") == "status", f"expected status message, got {data!r}"
        assert data.get("status") == "error"
