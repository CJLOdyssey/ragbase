"""session_service 领域逻辑单元测试（question 前置）。"""

from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Any

from services.session_service import with_question_message


def _run(run_id: str, parent: str | None = None, question: str = "问题") -> Any:
    return SimpleNamespace(id=run_id, parent_run_id=parent, question=question,
                           created_at=datetime.now(UTC))


def _msg(run_id: str, role: str, content: str) -> dict[str, Any]:
    return {"id": f"m-{run_id}", "role": role, "content": content, "thinking": None}


def test_question_prepended_when_no_user_message():
    run = _run("r1")
    msgs = [_msg("r1", "assistant", "答案")]
    out = with_question_message(run, msgs)
    assert out[0]["role"] == "user"
    assert out[0]["content"] == "问题"


def test_question_prepended_message_uses_run_timestamp():
    run = _run("r1")
    msgs = [_msg("r1", "assistant", "答案")]
    out = with_question_message(run, msgs)
    assert out[0]["created_at"] == run.created_at.isoformat()


def test_question_not_prepended_when_user_message_exists():
    run = _run("r1")
    msgs = [_msg("r1", "user", "用户原话"), _msg("r1", "assistant", "答案")]
    out = with_question_message(run, msgs)
    assert out == msgs
