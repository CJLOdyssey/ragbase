"""_kill_stuck_child_processes 测试（agent_pipeline 子进程清理）。"""

from unittest.mock import MagicMock, mock_open, patch

from tasks.agent_pipeline import _kill_stuck_child_processes


def test_kills_multiprocessing_spawn_children():
    """cmdline 中包含 multiprocessing.spawn 的子进程会被终止。"""
    pipe = MagicMock()
    pipe.__enter__.return_value = pipe
    pipe.stdout.read.return_value = "123\n"
    with (
        patch("tasks.agent_pipeline.subprocess.Popen", return_value=pipe) as popen,
        patch("tasks.agent_pipeline.open", mock_open(read_data="/usr/bin/python\0-m\0multiprocessing.spawn\0")),
        patch("tasks.agent_pipeline.os.kill") as m_kill,
        patch("tasks.agent_pipeline.os.getpid", return_value=999),
    ):
        _kill_stuck_child_processes()

    popen.assert_called_once()
    assert popen.call_args.args[0] == ["ps", "--ppid", "999", "-o", "pid=", "--no-headers"]
    m_kill.assert_called_once_with(123, 9)


def test_skips_non_spawn_and_missing_proc():
    """非 spawn 子进程及缺失的 /proc 条目会被忽略。"""
    pipe = MagicMock()
    pipe.__enter__.return_value = pipe
    pipe.stdout.read.return_value = "1\n2\n"

    def _fake_open(path, *a, **kw):
        if path == "/proc/1/cmdline":
            return mock_open(read_data="/usr/bin/python\0-u\0worker.py\0")()
        raise FileNotFoundError(path)

    with (
        patch("tasks.agent_pipeline.subprocess.Popen", return_value=pipe),
        patch("tasks.agent_pipeline.open", side_effect=_fake_open),
        patch("tasks.agent_pipeline.os.kill") as m_kill,
    ):
        _kill_stuck_child_processes()
    m_kill.assert_not_called()


def test_cleanup_failure_is_swallowed():
    """Popen 本身失败（PATH 中没有 ps）时不得向外传播。"""
    with patch("tasks.agent_pipeline.subprocess.Popen", side_effect=OSError("no ps")):
        _kill_stuck_child_processes()
