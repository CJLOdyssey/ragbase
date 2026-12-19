"""会话详情返回完整的 run 树 — 不折叠编辑链。"""

import pytest


@pytest.mark.asyncio
async def test_merge_edit_chains_removed(db_engine):
    from services import session_service

    assert not hasattr(session_service, "merge_edit_chains")


@pytest.mark.asyncio
async def test_question_message_per_run(db_engine):
    from services.session_service import with_question_message

    run = type("R", (), {"id": "r1", "question": "q2", "created_at": None})()
    msgs = with_question_message(run, [])
    assert msgs[0]["id"] == "run-r1-question"
    assert msgs[0]["content"] == "q2"
    # 编辑链版本（question_versions）挂到合成消息 → 分支导航可用；
    # 无编辑历史时为 None（前端按 undefined/空处理）。
    assert msgs[0]["user_versions"] is None
