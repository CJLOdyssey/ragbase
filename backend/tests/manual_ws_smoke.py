"""手动 WebSocket 冒烟：登录拿 cookie 后连 /api/ws/events。

用法：
  RAGBASE_BASE_URL=https://your-host EMAIL=user@example.com PASSWORD=xxx \
    .venv/Scripts/python.exe backend/tests/manual_ws_smoke.py
默认指向本地后端（http://127.0.0.1:8081）。不进 pytest 收集（文件名不以 test_ 开头）。
"""
import asyncio
import os
import sys

import httpx
import websockets


def _endpoint() -> tuple[str, str]:
    """从环境变量推导 HTTP/WS 端点，避免把目标地址写进源码。"""
    base = os.environ.get("RAGBASE_BASE_URL", "http://127.0.0.1:8081").rstrip("/")
    ws_base = base.replace("https://", "wss://", 1).replace("http://", "ws://", 1)
    return base, ws_base


BASE, WS_BASE = _endpoint()


async def main() -> int:
    email = os.environ.get("EMAIL", "")
    password = os.environ.get("PASSWORD", "")
    if not email or not password:
        print("EMAIL / PASSWORD 未设置")
        return 2

    async with httpx.AsyncClient(base_url=BASE, timeout=15) as client:
        resp = await client.post(
            "/api/auth/login", json={"email": email, "password": password}
        )
        print(f"login={resp.status_code}")
        if resp.status_code != 200:
            print(resp.text[:300])
            return 1
        cookies = {c.name: c.value for c in client.cookies.jar}
        if "access_token" not in cookies:
            print("no access_token cookie")
            return 1
        print("cookie=access_token present")

    # 1) 未认证连接应被拒绝（1008）
    try:
        async with websockets.connect(f"{WS_BASE}/api/ws/events") as ws:
            msg = await asyncio.wait_for(ws.recv(), timeout=5)
            print(f"anonymous_ws={msg[:100]}")
    except Exception as exc:  # noqa: BLE001
        print(f"anonymous_ws_exception={type(exc).__name__}: {exc}")

    # 2) 带 cookie 连接应成功
    cookie_header = "; ".join(f"{k}={v}" for k, v in cookies.items())
    try:
        async with websockets.connect(
            f"{WS_BASE}/api/ws/events", additional_headers={"Cookie": cookie_header}
        ) as ws:
            msg = await asyncio.wait_for(ws.recv(), timeout=8)
            print(f"authenticated_ws_first_message={str(msg)[:200]}")
            return 0
    except Exception as exc:  # noqa: BLE001
        print(f"authenticated_ws_failed={type(exc).__name__}: {exc}")
        return 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
