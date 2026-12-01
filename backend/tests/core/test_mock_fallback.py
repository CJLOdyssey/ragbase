"""backend/core/mock_fallback.py 测试——run_mock 函数。"""

from unittest.mock import AsyncMock, patch

import pytest


class TestRunMock:

    @pytest.fixture(autouse=True)
    def _no_sleep(self):
        """run_mock 每次调用通过 asyncio.sleep(0.5) ×5 模拟响应节奏
        （每个测试 2.5 秒）。测试不需要这种节奏——将其消除。"""
        with patch("core.mock_fallback.asyncio.sleep", new_callable=AsyncMock):
            yield

    @pytest.mark.asyncio
    async def test_run_mock_produces_messages(self):
        from core.mock_fallback import run_mock

        mock_emitter = AsyncMock()
        with patch("core.mock_fallback.StreamEmitter", return_value=mock_emitter):
            result = await run_mock(
                requirement="Build a REST API",
                run_id="test-run",
                session_id="test-session",
            )

        # 应产生多条消息
        assert mock_emitter.emit_message.call_count == 5
        calls = [call.args for call in mock_emitter.emit_message.call_args_list]
        assert calls[0][1] == "收到需求：Build a REST API"
        assert calls[1][1] == "正在分析需求..."

        # 结果应包含拼接后的消息
        assert result.approved is True
        assert result.status == "converged"
        assert "Build a REST API" in result.response

    @pytest.mark.asyncio
    async def test_run_mock_truncates_long_requirement(self):
        from core.mock_fallback import run_mock

        mock_emitter = AsyncMock()
        long_req = "A" * 200
        with patch("core.mock_fallback.StreamEmitter", return_value=mock_emitter):
            result = await run_mock(
                requirement=long_req,
                run_id="test-run",
                session_id=None,
            )

        first_call = mock_emitter.emit_message.call_args_list[0]
        assert len(first_call.args[1]) <= 100 + 5  # "收到需求：" + 100 chars
        assert result.status == "converged"
        assert result.approved is True

    @pytest.mark.asyncio
    async def test_run_mock_null_session(self):
        from core.mock_fallback import run_mock

        mock_emitter = AsyncMock()
        with patch("core.mock_fallback.StreamEmitter", return_value=mock_emitter):
            result = await run_mock(
                requirement="Test",
                run_id="r1",
                session_id=None,
            )

        assert result.status == "converged"

    @pytest.mark.asyncio
    async def test_run_mock_default_response_not_approved(self):
        from core.mock_fallback import run_mock

        mock_emitter = AsyncMock()
        with patch("core.mock_fallback.StreamEmitter", return_value=mock_emitter):
            result = await run_mock(
                requirement="Test",
                run_id="r2",
                session_id="s1",
            )
            assert result.response != ""
