"""backend.tasks.registry 测试 — Celery 任务函数。"""
import logging
from unittest.mock import patch

import pytest
from celery.exceptions import Retry


class TestRunAgentTask:

    @patch("tasks.registry._run_async")
    def test_success(self, mock_run_async):
        mock_run_async.return_value = {"run_id": "run-1", "status": "completed"}
        from tasks.registry import run_agent

        result = run_agent.run(
            requirement="test req",
            run_id="run-1",
            session_id="sess-1",
            api_key="sk-test",
            api_base="http://api.test",
            model="test-model",
        )
        assert result == {"run_id": "run-1", "status": "completed"}

    def test_assertion_error_without_run_id(self):
        from tasks.registry import run_agent
        with pytest.raises(AssertionError, match="run_id must be provided"):
            run_agent.run(requirement="test", run_id=None)

    @patch("tasks.registry._report_run_error")
    @patch("tasks.registry._run_async", side_effect=Exception("pipeline crash"))
    def test_failure_without_mock_fallback(self, mock_run_async, mock_report):
        from tasks.registry import run_agent
        with patch("tasks.registry.ENABLE_MOCK_FALLBACK", False):
            # 直接调用模式：patch self.retry，以明确断言重试分支
            # 被执行，而不是依赖 Celery 内部实现。
            with patch.object(run_agent, "retry", side_effect=Retry) as mock_retry:
                with pytest.raises(Retry):
                    run_agent.run(requirement="test", run_id="run-1")
        mock_retry.assert_called_once()
        # 重试前先把错误上报到 run。
        mock_report.assert_called_once()
        assert mock_report.call_args[0][0] == "run-1"

    @patch("tasks.registry._report_run_error")
    @patch("tasks.registry._try_mock_fallback")
    @patch("tasks.registry._run_async", side_effect=Exception("pipeline crash"))
    def test_failure_with_mock_fallback_success(self, mock_run_async, mock_fallback, mock_report):
        from tasks.registry import run_agent
        mock_fallback.return_value = {"run_id": "run-1", "status": "completed", "fallback": True}

        with patch("tasks.registry.ENABLE_MOCK_FALLBACK", True):
            result = run_agent.run(requirement="test", run_id="run-1")

        assert result["fallback"] is True
        # 回退成功会短路：不上报错误，也不重试。
        mock_report.assert_not_called()

    @patch("tasks.registry._report_run_error")
    @patch("tasks.registry._try_mock_fallback", return_value=None)
    @patch("tasks.registry._run_async", side_effect=Exception("pipeline crash"))
    def test_failure_with_mock_fallback_returns_none(self, mock_run_async, mock_fallback, mock_report):
        from tasks.registry import run_agent

        with patch("tasks.registry.ENABLE_MOCK_FALLBACK", True):
            with patch.object(run_agent, "retry", side_effect=Retry) as mock_retry:
                with pytest.raises(Retry):
                    run_agent.run(requirement="test", run_id="run-1")
        # 回退返回 None → 上报错误并重试任务。
        mock_retry.assert_called_once()
        mock_report.assert_called_once()

    @patch("tasks.registry._run_async")
    def test_no_session_no_agent(self, mock_run_async):
        mock_run_async.return_value = {"run_id": "run-1", "status": "completed"}
        from tasks.registry import run_agent

        result = run_agent.run(
            requirement="test req",
            run_id="run-1",
            session_id=None,
            api_key=None,
            api_base=None,
            model=None,
        )
        assert result == {"run_id": "run-1", "status": "completed"}

    @patch("tasks.registry._run_async")
    def test_elapse_logging(self, mock_run_async, caplog):
        """SUCCESS 日志记录 elapsed 与 retry 信息。"""
        mock_run_async.return_value = {"run_id": "run-1", "status": "completed"}
        from tasks.registry import run_agent

        reg_logger = logging.getLogger("tasks.registry")
        reg_logger.propagate = True
        try:
            with caplog.at_level(logging.INFO, logger="tasks.registry"):
                result = run_agent.run(
                    requirement="test req",
                    run_id="run-1",
                )
        finally:
            reg_logger.propagate = False
        assert result["status"] == "completed"
        assert "Celery task SUCCESS" in caplog.text
        assert "run-1" in caplog.text


class TestIndexKnowledgeItemTask:

    @patch("tasks.registry._run_async")
    def test_success_returns_chunk_count(self, mock_run_async):
        mock_run_async.return_value = {"indexed": True, "chunks": 7}
        from tasks.registry import index_knowledge_item

        result = index_knowledge_item.run(knowledge_item_id="a1", user_id="u1")
        assert result == {"indexed": True, "chunks": 7}

    @patch("tasks.registry._run_async", side_effect=Exception("embed 503"))
    def test_failure_retries(self, mock_run_async):
        """声明了 max_retries=2 就必须真的重试（瞬时故障恢复），而非直接失败。"""
        from tasks.registry import index_knowledge_item

        with patch.object(index_knowledge_item, "retry", side_effect=Retry) as mock_retry:
            with pytest.raises(Retry):
                index_knowledge_item.run(knowledge_item_id="a1", user_id="u1")
        mock_retry.assert_called_once()


def test_task_names_unique():
    """Celery 任务名全局唯一（重复注册会互相覆盖）。"""
    from tasks.registry import complete_agent, health_snapshot, index_knowledge_item, reindex_sweep, run_agent

    names = [
        t.name
        for t in (run_agent, index_knowledge_item, reindex_sweep, health_snapshot, complete_agent)
    ]
    assert len(names) == len(set(names))


class TestCompleteAgentTask:

    @patch("tasks.registry._run_async")
    def test_success(self, mock_run_async):
        mock_run_async.return_value = None
        from tasks.registry import complete_agent

        result = complete_agent.run(
            content="hello",
            run_id="run-1",
            api_key="sk-test",
            api_base=None,
            model=None,
            thinking=None,
        )
        assert result is None

    @patch("tasks.registry._run_async")
    def test_success_with_thinking(self, mock_run_async):
        mock_run_async.return_value = None
        from tasks.registry import complete_agent

        result = complete_agent.run(
            content="hello",
            run_id="run-1",
            api_key="sk-test",
            api_base="https://api.deepseek.com",
            model="deepseek-v4",
            thinking="prev thought",
        )
        assert result is None

    @patch("tasks.registry._run_async", side_effect=Exception("stream failed"))
    def test_failure_raises(self, mock_run_async):
        from tasks.registry import complete_agent

        with pytest.raises(Exception, match="stream failed"):
            complete_agent.run(
                content="test",
                run_id="run-1",
                api_key="sk-test",
            )

    @patch("tasks.registry._run_async")
    def test_success_with_custom_model_and_base(self, mock_run_async):
        mock_run_async.return_value = None
        from tasks.registry import complete_agent

        result = complete_agent.run(
            content="test content",
            run_id="run-cust",
            api_key="sk-key",
            api_base="https://custom.api.com",
            model="custom-model",
            thinking=None,
        )
        assert result is None


class TestIndexTaskRetryPolicyAndTimeout:
    @patch("tasks.registry._run_async", side_effect=RuntimeError("未配置可用的 LLM 密钥"))
    def test_permanent_error_is_not_retried(self, mock_run_async):
        from tasks.registry import index_knowledge_item

        with patch.object(index_knowledge_item, "retry") as mock_retry:
            with pytest.raises(RuntimeError, match="未配置可用的 LLM"):
                index_knowledge_item.run(knowledge_item_id="a1", user_id="u1")
        mock_retry.assert_not_called()

    @patch("tasks.registry._run_async", side_effect=Exception("embed 503"))
    def test_transient_error_retries_with_countdown(self, mock_run_async):
        from celery.exceptions import Retry
        from tasks.registry import INDEX_TASK_RETRY_BASE_SECONDS, index_knowledge_item

        with patch.object(index_knowledge_item, "retry", side_effect=Retry) as mock_retry:
            with pytest.raises(Retry):
                index_knowledge_item.run(knowledge_item_id="a1", user_id="u1")
        assert mock_retry.call_args.kwargs["countdown"] >= INDEX_TASK_RETRY_BASE_SECONDS

    def test_index_task_has_longer_independent_timeout(self):
        from tasks.registry import (
            INDEX_TASK_SOFT_TIME_LIMIT,
            INDEX_TASK_TIME_LIMIT,
            index_knowledge_item,
        )

        assert INDEX_TASK_SOFT_TIME_LIMIT >= 1500
        assert INDEX_TASK_TIME_LIMIT >= 1800
        assert index_knowledge_item.soft_time_limit == INDEX_TASK_SOFT_TIME_LIMIT
        assert index_knowledge_item.time_limit == INDEX_TASK_TIME_LIMIT
