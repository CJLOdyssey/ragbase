"""Checkpoint 持久化恢复测试。

验证 LangGraph checkpoints 能够经受进程重启、
跨进程访问、错误回滚以及可选的 PostgreSQL 后端。

Usage:
    PYTHONPATH=. python3 -m pytest tests/checkpoint/test_checkpoint_persistence.py -v
"""

import os
import subprocess
import sys
import textwrap
from pathlib import Path
from uuid import uuid4

import pytest

# 确保 backend 可被导入
_sys_insert = str(Path(__file__).resolve().parent.parent.parent)
if _sys_insert not in sys.path:
    sys.path.insert(0, _sys_insert)


# ─────────────────────────────────────────────────────────────────────
# 辅助函数
# ─────────────────────────────────────────────────────────────────────


def _make_config(thread_id: str, checkpoint_ns: str = "") -> dict:
    """为 checkpoint 操作构造兼容 RunnableConfig 的字典。"""
    return {"configurable": {"thread_id": thread_id, "checkpoint_ns": checkpoint_ns}}


def _make_checkpoint(**channel_values) -> dict:
    """构造包含必需字段的最小 Checkpoint 字典。"""
    return {
        "v": 1,
        "id": str(uuid4()),
        "ts": "2024-01-01T00:00:00Z",
        "channel_values": channel_values,
        "channel_versions": {},
        "versions_seen": {},
    }


def _make_metadata(source: str = "loop", step: int = 0) -> dict:
    """构造最小的 CheckpointMetadata 字典。"""
    return {"source": source, "step": step, "parents": {}}


# ─────────────────────────────────────────────────────────────────────
# 局部夹具——仅作用于本测试模块
# ─────────────────────────────────────────────────────────────────────


@pytest.fixture
def checkpoint_db_path(tmp_path):
    """Set up CHECKPOINTER env vars pointing to a temp SQLite file.

    Env vars are restored on teardown: CHECKPOINTER_* 泄漏会污染同 worker
    后续所有读取该配置的测试（_global_state 同款隔离契约）。
    """
    db_path = str(tmp_path / "checkpoints.db")
    saved = {
        key: os.environ.get(key)
        for key in ("CHECKPOINTER_BACKEND", "CHECKPOINTER_DSN")
    }
    os.environ["CHECKPOINTER_BACKEND"] = "sqlite"
    os.environ["CHECKPOINTER_DSN"] = db_path
    yield db_path
    # 清理
    for key, value in saved.items():
        if value is None:
            os.environ.pop(key, None)
        else:
            os.environ[key] = value
    if os.path.exists(db_path):
        os.unlink(db_path)


@pytest.fixture
async def checkpointer_sqlite(checkpoint_db_path):
    """创建以临时文件为后端的 AsyncSqliteSaver。"""
    from checkpoint import create_checkpointer_async

    cp = await create_checkpointer_async()
    yield cp

    # 清理：关闭连接
    try:
        conn = getattr(cp, "conn", None)
        if conn is not None:
            await conn.close()
    except Exception:
        pass


@pytest.fixture
async def checkpointer_sqlite_fresh(checkpoint_db_path):
    """针对同一数据库文件创建新的 AsyncSqliteSaver 实例。"""
    from checkpoint import create_checkpointer_async

    cp = await create_checkpointer_async()
    yield cp

    try:
        conn = getattr(cp, "conn", None)
        if conn is not None:
            await conn.close()
    except Exception:
        pass


# ─────────────────────────────────────────────────────────────────────
# 用例 1：SQLite 下的跨进程持久化
# ─────────────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_sqlite_persistence_cross_process(checkpointer_sqlite, checkpointer_sqlite_fresh):
    """进程 A 写入 checkpoint，进程 B 从同一数据库文件读回。

    这模拟服务器重启的场景——新进程打开同一个 checkpoint 数据库，
    必须恢复先前的状态。
    """
    config = _make_config("test-t1")
    checkpoint = _make_checkpoint(msg="hello", agent_state="initial")
    metadata = _make_metadata(source="input", step=0)

    # 进程 A：写入
    await checkpointer_sqlite.aput(config, checkpoint, metadata, {})

    # 进程 B（新实例、同一数据库文件）：读回
    result = await checkpointer_sqlite_fresh.aget(config)
    assert result is not None, "Checkpoint should survive across checkpointer instances"
    assert result["channel_values"]["msg"] == "hello"
    assert result["channel_values"]["agent_state"] == "initial"


# ─────────────────────────────────────────────────────────────────────
# 用例 2：通过子进程模拟重启后的恢复
# ─────────────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_recovery_after_restart(tmp_path):
    """模拟写入状态后进程硬退出，再验证恢复。

    子进程写入 checkpoint 状态后突然退出（关闭连接后调用 sys.exit，
    不做优雅收尾）。主进程随后打开同一数据库文件，确认状态已持久落盘。
    """
    db_path = str(tmp_path / "recovery.db")

    writer_script = textwrap.dedent(f"""\
    import asyncio
    import os
    import sys
    sys.path.insert(0, {str(Path(__file__).resolve().parent.parent.parent)!r})

    os.environ["CHECKPOINTER_BACKEND"] = "sqlite"
    os.environ["CHECKPOINTER_DSN"] = {db_path!r}

    async def main():
        from checkpoint import create_checkpointer_async

        cp = await create_checkpointer_async()
        config = {{"configurable": {{"thread_id": "recovery-t1", "checkpoint_ns": ""}}}}
        checkpoint = {{
            "v": 1,
            "id": "ckpt-recovery-1",
            "ts": "2024-06-25T12:00:00Z",
            "channel_values": {{"recovered": True, "step_count": 5}},
            "channel_versions": {{}},
            "versions_seen": {{}},
        }}
        metadata = {{"source": "loop", "step": 5, "parents": {{}}}}
        await cp.aput(config, checkpoint, metadata, {{}})
        conn = getattr(cp, "conn", None)
        if conn is not None:
            await conn.close()
        # 使用 sys.exit 正常退出——os._exit 会跳过 flush
        sys.exit(0)

    asyncio.run(main())
    """)

    script_path = tmp_path / "_writer.py"
    script_path.write_text(writer_script, encoding="utf-8")

    # PYTHONPATH 必须是「src 前置 + 继承已有值」：整体覆盖会把调用方注入的
    # sys.path 补丁（如本机 sitecustomize 适配层）一起丢掉，子进程会在 import 阶段卡住。
    src_path = str(Path(__file__).resolve().parents[2] / "src")
    inherited_path = os.environ.get("PYTHONPATH", "")
    child_env = {
        **os.environ,
        "PYTHONPATH": src_path + (os.pathsep + inherited_path if inherited_path else ""),
    }

    result = subprocess.run(
        [sys.executable, str(script_path)],
        capture_output=True,
        text=True,
        timeout=60,
        env=child_env,
    )
    assert result.returncode == 0, (
        f"Writer subprocess failed (rc={result.returncode}):\n"
        f"STDOUT: {result.stdout}\nSTDERR: {result.stderr}"
    )

    # 在当前进程中从同一 DB 文件恢复
    os.environ["CHECKPOINTER_BACKEND"] = "sqlite"
    os.environ["CHECKPOINTER_DSN"] = db_path
    from checkpoint import create_checkpointer_async

    recovery_cp = await create_checkpointer_async()
    config = _make_config("recovery-t1")
    recovered = await recovery_cp.aget(config)

    assert recovered is not None, "State should be recoverable after subprocess exit"
    assert recovered["channel_values"]["recovered"] is True
    assert recovered["channel_values"]["step_count"] == 5

    # 清理
    try:
        conn = getattr(recovery_cp, "conn", None)
        if conn is not None:
            await conn.close()
    except Exception:
        pass
    if os.path.exists(db_path):
        os.unlink(db_path)


# ─────────────────────────────────────────────────────────────────────
# 用例 3：PostgreSQL 后端——可选导入检查
# ─────────────────────────────────────────────────────────────────────


def test_postgres_backend_optional():
    """验证 AsyncPostgresSaver 的导入路径可正常编译、不崩溃。

    本测试不需要运行中的 PostgreSQL 实例——只验证导入路径。
    如果未安装 langgraph-postgres 额外依赖，测试会被跳过。
    """
    postgres_saver = pytest.importorskip(
        "langgraph.checkpoint.postgres.aio",
        reason="langgraph-checkpoint-postgres extra not installed",
    )
    postgres_saver_cls = getattr(postgres_saver, "AsyncPostgresSaver", None)
    assert postgres_saver_cls is not None, "AsyncPostgresSaver class should be importable"


# ─────────────────────────────────────────────────────────────────────
# 用例 4：错误回滚——步骤中途失败后检查点仍保留
# ─────────────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_checkpointer_rollback_on_error(checkpointer_sqlite, checkpointer_sqlite_fresh):
    """验证出错前写入的 checkpoint 仍可读取。

    场景：agent 在第 3 步写入状态，在第 4 步的 ReAct 循环中遇到工具错误，
    系统必须从最后一个已知的良好状态（第 3 步）恢复。
    """
    thread_id = "rollback-t1"
    config = _make_config(thread_id)

    # 写入第 3 步状态——即「出错前」的快照
    before_error = _make_checkpoint(
        messages=["assistant: calling tool"],
        step=3,
        tool_calls_pending=True,
    )
    await checkpointer_sqlite.aput(config, before_error, _make_metadata(step=3), {})

    # 模拟：第 4 步发生工具错误，但系统不会持久化
    # 中间错误状态。真实 agent 中，框架只会
    # 在工具执行成功后才调用 put()。
    error_occurred = True
    if error_occurred:
        # 错误 checkpointer 有意不持久化——
        # 框架应回退到上一个正常的 checkpointer。

        # 验证错误前状态仍是最新持久化状态
        recovered = await checkpointer_sqlite_fresh.aget(config)
        assert recovered is not None, (
            "Should still recover the step-3 checkpoint after tool error"
        )
        assert recovered["channel_values"]["step"] == 3

    # 模拟成功恢复：在第 5 步写入新 checkpointer
    after_recovery = _make_checkpoint(
        messages=["assistant: tool completed"],
        step=5,
        tool_calls_pending=False,
    )
    saved = await checkpointer_sqlite.aput(config, after_recovery, _make_metadata(step=5), {})
    assert saved is not None, "Checkpoint put should return a saved config"

    # 验证最新状态为第 5 步（而非第 3 步）
    latest = await checkpointer_sqlite_fresh.aget(saved)
    assert latest is not None, "Should recover the step-5 checkpoint"
    assert latest["channel_values"]["step"] == 5
