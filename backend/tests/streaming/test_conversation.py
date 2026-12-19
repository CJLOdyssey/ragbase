"""chat pipeline 与 stream emitter 测试。"""

from unittest.mock import AsyncMock, patch

import pytest


@pytest.mark.asyncio
async def test_run_chat_pipeline_importable():
    """验证 chat pipeline 与 run_chat 可导入。"""
    from tasks import _run_chat_pipeline, run_chat

    assert _run_chat_pipeline is not None
    assert run_chat is not None


@pytest.mark.asyncio
async def test_stream_emitter_buffers_chunks():
    """验证 StreamEmitter 在发布前会缓冲流式数据块。"""
    from streaming.emitter import StreamEmitter

    with (
        patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub,
        patch("streaming.emitter.save_message", new_callable=AsyncMock) as mock_save,
    ):
        emitter = StreamEmitter("test-run")
        await emitter({"event": "on_custom_token", "data": {"content": "Hello"}})
        await emitter({"event": "on_custom_token", "data": {"content": " World"}})
        await emitter({"event": "on_node_end", "data": {}})
        assert mock_pub.await_count == 3
        final_payload = mock_pub.await_args_list[-1].args[1]
        assert final_payload["type"] == "message"
        assert final_payload["content"] == "Hello World"
        mock_save.assert_awaited_once()
        assert mock_save.await_args.kwargs["content"] == "Hello World"


@pytest.mark.asyncio
async def test_stream_emitter_custom_thinking_events():
    """思考链内容通过 on_custom_thinking 事件流式传输。"""
    from streaming.emitter import StreamEmitter

    with (
        patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub,
        patch("streaming.emitter.save_message", new_callable=AsyncMock) as mock_save,
    ):
        emitter = StreamEmitter("test-run")
        await emitter({
            "event": "on_custom_thinking",
            "data": {"content": "search({\"input\": \"query\"})"},
        })
        mock_pub.assert_awaited()
        payload = mock_pub.await_args[0][1]
        assert payload["type"] == "thinking_stream"
        assert "search" in payload["content"]
        mock_save.assert_not_awaited()
