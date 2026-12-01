"""session 聚合领域逻辑 —— 编辑链折叠与需求前置。

从 routers/sessions.py 中提取出来，使 HTTP 层保持轻量。
"""

from typing import Any

from .text_utils import parse_json_list


def with_requirement_message(run: Any, messages: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """当 run 没有持久化的用户消息时，将 run 的需求作为一条合成用户消息
    前置插入。chat_messages 只存储 assistant/agent 的轮次；
    用户提示词保存在 run 的 ``requirement`` 字段中。"""
    if any(m.get("role") == "user" for m in messages):
        return messages
    req = (run.requirement or "").strip()
    if not req:
        return messages
    run_ts = getattr(run, "created_at", None)
    return [
        {
            "id": f"run-{run.id}-requirement",
            "role": "user",
            "agent_name": "我",
            "content": req,
            "thinking": None,
            "round_number": 0,
            "created_at": run_ts.isoformat() if run_ts else None,
            "user_versions": parse_json_list(getattr(run, "requirement_versions", None)),
        },
        *messages,
    ]

