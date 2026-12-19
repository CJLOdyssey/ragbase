"""backend/streaming/emitter.py 的全面测试 — 覆盖所有事件处理器与边界情况。"""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest


@pytest.mark.requirement("REQ-RUN-002")
class TestStreamEmitterInit:
    """StreamEmitter 初始化测试。"""

    def test_init_attributes(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-abc")
        assert emitter._run_id == "run-abc"
        assert emitter._message_index == 0
        assert emitter._stream_buffer == []
        assert emitter._thinking_buffer == []
        assert emitter._pending_thinking is None
        assert emitter._pending_thinking_nodes is None


@pytest.mark.requirement("REQ-RUN-002")
class TestOnCustomToken:
    """on_custom_token 事件处理测试。"""

    @pytest.mark.asyncio
    async def test_appends_content_and_publishes(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-1")
        with patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub:
            await emitter({"event": "on_custom_token", "data": {"content": "hello"}})
            assert emitter._stream_buffer == ["hello"]
            mock_pub.assert_awaited_once_with(
                "run-1",
                {"type": "stream", "agent_name": "Agent", "content": "hello"},
            )

    @pytest.mark.asyncio
    async def test_empty_content_skips(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-2")
        with patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub:
            await emitter({"event": "on_custom_token", "data": {"content": ""}})
            assert emitter._stream_buffer == []
            mock_pub.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_missing_content_key_skips(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-3")
        with patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub:
            await emitter({"event": "on_custom_token", "data": {}})
            assert emitter._stream_buffer == []
            mock_pub.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_publish_failure_still_appends(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-4")
        with patch("streaming.emitter.publish_run_message", side_effect=Exception("redis down")):
            await emitter({"event": "on_custom_token", "data": {"content": "chunk"}})
            assert emitter._stream_buffer == ["chunk"]


@pytest.mark.requirement("REQ-RUN-002")
class TestOnCustomThinking:
    """on_custom_thinking 事件处理测试。"""

    @pytest.mark.asyncio
    async def test_appends_thinking_and_publishes(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-5")
        with patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub:
            await emitter({"event": "on_custom_thinking", "data": {"content": "reasoning"}})
            assert emitter._thinking_buffer == ["reasoning"]
            mock_pub.assert_awaited_once_with(
                "run-5",
                {"type": "thinking_stream", "agent_name": "Agent", "content": "reasoning"},
            )

    @pytest.mark.asyncio
    async def test_empty_content_skips(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-6")
        with patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub:
            await emitter({"event": "on_custom_thinking", "data": {"content": ""}})
            assert emitter._thinking_buffer == []
            mock_pub.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_publish_failure_still_appends(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-7")
        with patch("streaming.emitter.publish_run_message", side_effect=Exception("redis down")):
            await emitter({"event": "on_custom_thinking", "data": {"content": "thought"}})
            assert emitter._thinking_buffer == ["thought"]


@pytest.mark.requirement("REQ-RUN-002")
class TestOnNodeEnd:
    """on_node_end 事件测试 — 刷新两个缓冲区。"""

    @pytest.mark.asyncio
    async def test_flushes_stream_and_thinking_buffers(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-8")
        with (
            patch("streaming.emitter.publish_run_message", new_callable=AsyncMock),
            patch("streaming.emitter.save_message", new_callable=AsyncMock),
        ):
            emitter._stream_buffer = ["a", "b"]
            emitter._thinking_buffer = ["t1"]
            await emitter({"event": "on_node_end", "data": {}})
            assert emitter._stream_buffer == []
            assert emitter._thinking_buffer == []
            assert emitter._message_index == 1

    @pytest.mark.asyncio
    async def test_flush_with_empty_buffers_no_publish(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-9")
        with patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub:
            await emitter({"event": "on_node_end", "data": {}})
            mock_pub.assert_not_awaited()


@pytest.mark.requirement("REQ-RUN-002")
class TestOnChatModelStream:
    """on_chat_model_stream 事件测试。"""

    @pytest.mark.asyncio
    async def test_chunk_with_content(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-10")
        chunk = MagicMock()
        chunk.content = "hello"
        await emitter({"event": "on_chat_model_stream", "data": {"chunk": chunk}})
        assert emitter._stream_buffer == ["hello"]

    @pytest.mark.asyncio
    async def test_chunk_without_content_attr(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-11")
        await emitter({"event": "on_chat_model_stream", "data": {"chunk": "string"}})
        assert emitter._stream_buffer == []

    @pytest.mark.asyncio
    async def test_chunk_with_empty_content(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-12")
        chunk = MagicMock()
        chunk.content = ""
        await emitter({"event": "on_chat_model_stream", "data": {"chunk": chunk}})
        assert emitter._stream_buffer == []

    @pytest.mark.asyncio
    async def test_no_chunk_in_data(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-13")
        await emitter({"event": "on_chat_model_stream", "data": {}})
        assert emitter._stream_buffer == []

    @pytest.mark.asyncio
    async def test_chunk_is_none(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-14")
        await emitter({"event": "on_chat_model_stream", "data": {"chunk": None}})
        assert emitter._stream_buffer == []


@pytest.mark.requirement("REQ-RUN-002")
class TestOnChatModelEnd:
    """on_chat_model_end 事件测试。"""

    @pytest.mark.asyncio
    async def test_flushes_buffers(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-15")
        with (
            patch("streaming.emitter.publish_run_message", new_callable=AsyncMock),
            patch("streaming.emitter.save_message", new_callable=AsyncMock),
        ):
            emitter._stream_buffer = ["final content"]
            emitter._thinking_buffer = ["final thinking"]
            await emitter({"event": "on_chat_model_end", "data": {}})
            assert emitter._stream_buffer == []
            assert emitter._thinking_buffer == []


@pytest.mark.requirement("REQ-RUN-002")
class TestOnChainEnd:
    """on_chain_end 事件测试。"""

    @pytest.mark.asyncio
    async def test_langgraph_flushes(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-16")
        with (
            patch("streaming.emitter.publish_run_message", new_callable=AsyncMock),
            patch("streaming.emitter.save_message", new_callable=AsyncMock),
        ):
            emitter._stream_buffer = ["chain output"]
            await emitter({"event": "on_chain_end", "name": "LangGraph", "data": {}})
            assert emitter._stream_buffer == []

    @pytest.mark.asyncio
    async def test_non_langgraph_skips(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-17")
        emitter._stream_buffer = ["keep"]
        await emitter({"event": "on_chain_end", "name": "SomeOther", "data": {}})
        assert emitter._stream_buffer == ["keep"]

    @pytest.mark.asyncio
    async def test_missing_name_skips(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-18")
        emitter._stream_buffer = ["keep"]
        await emitter({"event": "on_chain_end", "data": {}})
        assert emitter._stream_buffer == ["keep"]


@pytest.mark.requirement("REQ-RUN-002")
class TestOnThinkingNodes:
    """on_thinking_nodes 事件测试。"""

    @pytest.mark.asyncio
    async def test_emits_thinking_nodes_via_event(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-19")
        nodes = [{"title": "Step 1"}]
        await emitter({"event": "on_thinking_nodes", "data": {"nodes": nodes}})
        assert emitter._pending_thinking_nodes == [{"title": "Step 1"}]

    @pytest.mark.asyncio
    async def test_empty_nodes_skips(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-20")
        await emitter({"event": "on_thinking_nodes", "data": {"nodes": []}})
        assert emitter._pending_thinking_nodes is None


@pytest.mark.requirement("REQ-RUN-002")
class TestOnToolComplete:
    """on_tool_complete 事件测试。"""

    @pytest.mark.asyncio
    async def test_success_status(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-21")
        with patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub:
            await emitter({"event": "on_tool_complete", "data": {"toolName": "search", "status": "success"}})
            mock_pub.assert_awaited_once()
            payload = mock_pub.await_args[0][1]
            assert payload["type"] == "tool_complete"
            assert "成功" in payload["node"]["content"]

    @pytest.mark.asyncio
    async def test_failure_status(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-22")
        with patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub:
            await emitter({"event": "on_tool_complete", "data": {"toolName": "calc", "status": "error"}})
            payload = mock_pub.await_args[0][1]
            assert "失败" in payload["node"]["content"]

    @pytest.mark.asyncio
    async def test_missing_fields_uses_defaults(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-23")
        with patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub:
            await emitter({"event": "on_tool_complete", "data": {}})
            payload = mock_pub.await_args[0][1]
            assert payload["node"]["toolName"] == ""
            assert payload["node"]["status"] == "success"

    @pytest.mark.asyncio
    async def test_publish_failure_handled(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-24")
        with patch("streaming.emitter.publish_run_message", side_effect=Exception("fail")):
            # Should not raise
            await emitter({"event": "on_tool_complete", "data": {"toolName": "x", "status": "success"}})


@pytest.mark.requirement("REQ-RUN-002")
class TestOnClientAction:
    """on_client_action 事件测试。"""

    @pytest.mark.asyncio
    async def test_publishes_action(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-25")
        with patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub:
            await emitter({"event": "on_client_action", "data": {"action": {"type": "scroll"}}})
            mock_pub.assert_awaited_once_with(
                "run-25",
                {"type": "client_action", "agent_name": "Agent", "action": {"type": "scroll"}},
            )

    @pytest.mark.asyncio
    async def test_publish_failure_does_not_break_callback_chain(self):
        """副作用事件失败必须被吞——流式回调链不能被 publish 异常打断。"""
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-25b")
        with patch(
            "streaming.emitter.publish_run_message", side_effect=Exception("Redis down")
        ):
            # 不应抛：后续 on_custom_token 事件仍正常处理。
            await emitter({"event": "on_client_action", "data": {"action": {"type": "scroll"}}})
            await emitter({"event": "on_custom_token", "data": {"content": "hi"}})
        assert emitter._stream_buffer == ["hi"]


@pytest.mark.requirement("REQ-RUN-002")
class TestOnToolResults:
    """on_tool_results 事件测试。"""

    @pytest.mark.asyncio
    async def test_on_tool_results_with_valid_data(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-27")
        with patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub:
            await emitter({
                "event": "on_tool_results",
                "data": {
                    "tool_name": "search",
                    "tool_call_id": "call-1",
                    "references": [{"id": "r1"}],
                },
            })
            mock_pub.assert_awaited_once()

    @pytest.mark.asyncio
    async def test_publish_failure_swallowed(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-27b")
        with patch(
            "streaming.emitter.publish_run_message", side_effect=Exception("Redis down")
        ):
            await emitter({
                "event": "on_tool_results",
                "data": {
                    "tool_name": "search",
                    "tool_call_id": "call-1",
                    "references": [{"id": "r1"}],
                },
            })

    @pytest.mark.asyncio
    async def test_empty_refs_skips(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-27")
        with patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub:
            await emitter({
                "event": "on_tool_results",
                "data": {"tool_name": "search", "tool_call_id": "c1", "references": []},
            })
            mock_pub.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_empty_tool_name_skips(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-28")
        with patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub:
            await emitter({
                "event": "on_tool_results",
                "data": {"tool_name": "", "tool_call_id": "c1", "references": [{"id": "r1"}]},
            })
            mock_pub.assert_not_awaited()


@pytest.mark.requirement("REQ-RUN-002")
class TestOnToolStart:
    """工具启动事件由 graph 以 on_custom_thinking 形式发出。"""

    @pytest.mark.asyncio
    async def test_emits_tool_thought(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-29")
        with (
            patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub,
            patch("streaming.emitter.save_message", new_callable=AsyncMock),
        ):
            await emitter({
                "event": "on_custom_thinking",
                "data": {"content": "search({\"query\": \"test\"})"},
            })
            payload = mock_pub.await_args[0][1]
            assert payload["type"] == "thinking_stream"
            assert "search" in payload["content"]
            # thinking 不是已保存消息 —— 索引必须保持为 0。
            assert emitter._message_index == 0

    @pytest.mark.asyncio
    async def test_buffer_overflow_drops_oldest(self):
        from streaming.emitter import StreamEmitter

        # 30 字符切片 × 10 = 300 字符，超过 100 字符上限会触发
        # 溢出分支（默认上限为 20000，单元测试中无法触达）。
        with patch.dict("os.environ", {"STREAM_MAX_BUFFER_SIZE": "100"}):
            emitter = StreamEmitter("run-30")
            with (
                patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub,
                patch("streaming.emitter.save_message", new_callable=AsyncMock),
            ):
                for i in range(10):
                    await emitter({
                        "event": "on_custom_thinking",
                        "data": {"content": f"chunk-{i}-" + "x" * 24},
                    })
                payload = mock_pub.await_args[0][1]
                assert payload["type"] == "thinking_stream"
                # 缓冲区会丢弃最旧的切片，保留最新的切片。
                buffered = "".join(emitter._thinking_buffer)
                assert "chunk-0-" not in buffered
                assert "chunk-9-" in buffered


@pytest.mark.requirement("REQ-RUN-002")
class TestOnToolEnd:
    """工具结果事件由 graph 以 on_custom_thinking 形式发出。"""

    @pytest.mark.asyncio
    async def test_emits_tool_result_thought(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-31")
        with (
            patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub,
            patch("streaming.emitter.save_message", new_callable=AsyncMock),
        ):
            await emitter({
                "event": "on_custom_thinking",
                "data": {"content": "[result] search → search results here"},
            })
            payload = mock_pub.await_args[0][1]
            assert payload["type"] == "thinking_stream"
            assert "[result]" in payload["content"]
            assert emitter._message_index == 0

    @pytest.mark.asyncio
    async def test_long_output_streamed_verbatim(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-32")
        long_output = "y" * 600
        with (
            patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub,
            patch("streaming.emitter.save_message", new_callable=AsyncMock),
        ):
            await emitter({
                "event": "on_custom_thinking",
                "data": {"content": f"[result] mytool → {long_output}"},
            })
            payload = mock_pub.await_args[0][1]
            assert payload["type"] == "thinking_stream"
            # Thinking is streamed verbatim (no truncation) — the full content
            # is published so the frontend receives the complete tool result.
            assert payload["content"] == f"[result] mytool → {long_output}"


@pytest.mark.requirement("REQ-RUN-002")
class TestEmitBalanceWarning:
    """emit_balance_warning 测试。"""

    @pytest.mark.asyncio
    async def test_default_message(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-33")
        with patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub:
            await emitter.emit_balance_warning()
            payload = mock_pub.await_args[0][1]
            assert payload["type"] == "balance_warning"
            assert payload["agent_name"] == "System"
            assert "余额" in payload["content"]

    @pytest.mark.asyncio
    async def test_custom_message(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-34")
        with patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub:
            await emitter.emit_balance_warning("custom warning")
            payload = mock_pub.await_args[0][1]
            assert payload["content"] == "custom warning"

    @pytest.mark.asyncio
    async def test_publish_failure_swallowed(self):
        """余额告警是建议性事件：Redis 失败不得冒泡中断生成。"""
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-34b")
        with patch(
            "streaming.emitter.publish_run_message", side_effect=Exception("Redis down")
        ):
            await emitter.emit_balance_warning()


@pytest.mark.requirement("REQ-RUN-002")
class TestEmitThinkingNodes:
    """emit_thinking_nodes 逻辑测试。"""

    def test_first_call_sets_nodes(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-35")
        emitter.emit_thinking_nodes([{"a": 1}, {"b": 2}])
        assert emitter._pending_thinking_nodes == [{"a": 1}, {"b": 2}]

    def test_subsequent_calls_append(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-36")
        emitter._pending_thinking_nodes = [{"a": 1}]
        emitter.emit_thinking_nodes([{"b": 2}])
        assert len(emitter._pending_thinking_nodes) == 2

    def test_caps_at_20(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-37")
        emitter._pending_thinking_nodes = [{"i": i} for i in range(15)]
        emitter.emit_thinking_nodes([{"i": i} for i in range(15, 30)])
        assert len(emitter._pending_thinking_nodes) == 20
        assert emitter._pending_thinking_nodes[-1] == {"i": 29}

    def test_first_call_caps_at_20(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-38")
        emitter.emit_thinking_nodes([{"i": i} for i in range(25)])
        assert len(emitter._pending_thinking_nodes) == 20


@pytest.mark.requirement("REQ-RUN-002")
class TestFlushBuffers:
    """_flush_buffers 内部方法测试。"""

    @pytest.mark.asyncio
    async def test_stream_only_publishes_message_and_saves(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-39")
        with (
            patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub,
            patch("streaming.emitter.save_message", new_callable=AsyncMock) as mock_save,
        ):
            emitter._stream_buffer = ["hello", " ", "world"]
            await emitter._flush_buffers()
            assert emitter._message_index == 1
            mock_pub.assert_awaited_once()
            msg_payload = mock_pub.await_args[0][1]
            assert msg_payload["type"] == "message"
            assert msg_payload["role"] == "assistant"
            assert msg_payload["content"] == "hello world"
            assert msg_payload["round_number"] == 1
            mock_save.assert_awaited_once_with(
                run_id="run-39",
                role="assistant",
                agent_name="Agent",
                content="hello world",
                thinking="",
                round_number=1,
                sources=[],
            )

    @pytest.mark.asyncio
    async def test_thinking_only_publishes_thinking_done(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-40")
        with patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub:
            emitter._thinking_buffer = ["reasoning"]
            await emitter._flush_buffers()
            # 应发布 thinking_done
            calls = [c for c in mock_pub.await_args_list if c[0][1].get("type") == "thinking_done"]
            assert len(calls) == 1
            assert calls[0][0][1]["thinking"] == "reasoning"

    @pytest.mark.asyncio
    async def test_both_buffers_flushed(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-41")
        with (
            patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub,
            patch("streaming.emitter.save_message", new_callable=AsyncMock),
        ):
            emitter._stream_buffer = ["content"]
            emitter._thinking_buffer = ["thought"]
            await emitter._flush_buffers()
            # 两次发布调用：消息先于 thinking_done（严格顺序 ——
            # 前端先渲染最终消息，再关闭 thinking）。
            assert mock_pub.await_count == 2
            types = [c[0][1]["type"] for c in mock_pub.await_args_list]
            assert types == ["message", "thinking_done"]

    @pytest.mark.asyncio
    async def test_thinking_done_with_pending_nodes(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-42")
        with (
            patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub,
            patch("streaming.emitter.save_message", new_callable=AsyncMock),
        ):
            emitter._thinking_buffer = ["thought"]
            emitter._pending_thinking_nodes = [{"title": "Step 1"}]
            await emitter._flush_buffers()
            thinking_done_call = [c for c in mock_pub.await_args_list if c[0][1].get("type") == "thinking_done"]
            assert len(thinking_done_call) == 1
            assert thinking_done_call[0][0][1]["nodes"] == [{"title": "Step 1"}]
            assert emitter._pending_thinking_nodes is None

    @pytest.mark.asyncio
    async def test_thinking_done_without_nodes_no_nodes_key(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-43")
        with (
            patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub,
            patch("streaming.emitter.save_message", new_callable=AsyncMock),
        ):
            emitter._thinking_buffer = ["thought"]
            await emitter._flush_buffers()
            thinking_done_call = [c for c in mock_pub.await_args_list if c[0][1].get("type") == "thinking_done"]
            assert "nodes" not in thinking_done_call[0][0][1]

    @pytest.mark.asyncio
    async def test_empty_thinking_buffer_stripped(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-44")
        with (
            patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub,
            patch("streaming.emitter.save_message", new_callable=AsyncMock),
        ):
            emitter._thinking_buffer = ["  ", "  "]
            await emitter._flush_buffers()
            thinking_done_call = [c for c in mock_pub.await_args_list if c[0][1].get("type") == "thinking_done"]
            assert len(thinking_done_call) == 0

    @pytest.mark.asyncio
    async def test_publish_message_failure_handled(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-45")
        with (
            patch("streaming.emitter.publish_run_message", side_effect=Exception("fail")),
            patch("streaming.emitter.save_message", new_callable=AsyncMock),
        ):
            emitter._stream_buffer = ["content"]
            # 不应抛出异常
            await emitter._flush_buffers()

    @pytest.mark.asyncio
    async def test_save_failure_keeps_publish_independent(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-45b")
        with (
            patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub,
            patch("streaming.emitter.save_message", side_effect=Exception("db down")),
        ):
            emitter._stream_buffer = ["content"]
            # 保存失败不得抛错，且发布必须已发生
            # （发布与保存已解耦，因此发布失败不会丢弃
            # 历史消息，反之亦然）。
            await emitter._flush_buffers()
            assert mock_pub.await_count == 1

    @pytest.mark.asyncio
    async def test_publish_thinking_done_failure_handled(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-46")
        call_count = 0

        async def _mock_publish(run_id, payload):
            nonlocal call_count
            call_count += 1
            if payload.get("type") == "thinking_done":
                raise Exception("thinking publish fail")

        with (
            patch("streaming.emitter.publish_run_message", side_effect=_mock_publish),
            patch("streaming.emitter.save_message", new_callable=AsyncMock),
        ):
            emitter._thinking_buffer = ["thought"]
            emitter._stream_buffer = ["content"]
            # 不应抛出异常
            await emitter._flush_buffers()

    @pytest.mark.asyncio
    async def test_message_index_increments(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-47")
        with (
            patch("streaming.emitter.publish_run_message", new_callable=AsyncMock),
            patch("streaming.emitter.save_message", new_callable=AsyncMock),
        ):
            emitter._stream_buffer = ["first"]
            await emitter._flush_buffers()
            assert emitter._message_index == 1
            emitter._stream_buffer = ["second"]
            await emitter._flush_buffers()
            assert emitter._message_index == 2


@pytest.mark.requirement("REQ-RUN-002")
class TestPersistPartial:
    """取消路径：半截正文与思考内容落库（persist_partial）。"""

    @pytest.mark.asyncio
    async def test_persists_partial_content_and_thinking(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-cancel-1")
        emitter._stream_buffer = ["半截正文"]
        emitter._thinking_buffer = ["部分推理"]
        with patch("streaming.emitter.save_message", new_callable=AsyncMock) as mock_save:
            await emitter.persist_partial()

        mock_save.assert_awaited_once()
        kwargs = mock_save.await_args.kwargs
        assert kwargs["run_id"] == "run-cancel-1"
        assert kwargs["content"] == "半截正文"
        assert kwargs["thinking"] == "部分推理"
        # 落库后缓冲清空，索引推进。
        assert emitter._stream_buffer == []
        assert emitter._thinking_buffer == []
        assert emitter._message_index == 1

    @pytest.mark.asyncio
    async def test_persist_empty_buffers_returns_early(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-cancel-2")
        with patch("streaming.emitter.save_message", new_callable=AsyncMock) as mock_save:
            await emitter.persist_partial()

        mock_save.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_persist_partial_save_failure_swallowed(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-cancel-3")
        emitter._stream_buffer = ["content"]
        with patch(
            "streaming.emitter.save_message", side_effect=Exception("db down")
        ):
            # 落库失败不抛：取消路径必须优先保证不中断。
            await emitter.persist_partial()

    @pytest.mark.asyncio
    async def test_whitespace_thinking_not_persisted_as_empty(self):
        """思考缓冲全空白 → thinking=None（strip 后为空）。"""
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-cancel-4")
        emitter._stream_buffer = ["正文"]
        emitter._thinking_buffer = ["  ", "\t"]
        with patch("streaming.emitter.save_message", new_callable=AsyncMock) as mock_save:
            await emitter.persist_partial()

        assert mock_save.await_args.kwargs["thinking"] is None


@pytest.mark.requirement("REQ-RUN-002")
class TestEmitMethod:
    """_emit 内部方法测试。"""

    @pytest.mark.asyncio
    async def test_publishes_and_saves_message(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-48")
        with (
            patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub,
            patch("streaming.emitter.save_message", new_callable=AsyncMock) as mock_save,
        ):
            await emitter.emit_message("Agent", "tool output")
            assert emitter._message_index == 1
            payload = mock_pub.await_args[0][1]
            assert payload["type"] == "message"
            assert payload["content"] == "tool output"
            assert payload["round_number"] == 1
            mock_save.assert_awaited_once()

    @pytest.mark.asyncio
    async def test_with_thinking_parameter(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-49")
        with (
            patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub,
            patch("streaming.emitter.save_message", new_callable=AsyncMock),
        ):
            await emitter.emit_message("Agent", "output", thinking="my thinking")
            payload = mock_pub.await_args[0][1]
            assert payload["thinking"] == "my thinking"

    @pytest.mark.asyncio
    async def test_uses_pending_thinking_if_no_explicit(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-50")
        emitter._pending_thinking = "stored thinking"
        with (
            patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub,
            patch("streaming.emitter.save_message", new_callable=AsyncMock),
        ):
            await emitter.emit_message("Agent", "output")
            payload = mock_pub.await_args[0][1]
            assert payload["thinking"] == "stored thinking"
            assert emitter._pending_thinking is None

    @pytest.mark.asyncio
    async def test_explicit_thinking_overrides_pending(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-51")
        emitter._pending_thinking = "pending"
        with (
            patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub,
            patch("streaming.emitter.save_message", new_callable=AsyncMock),
        ):
            await emitter.emit_message("Agent", "output", thinking="explicit")
            payload = mock_pub.await_args[0][1]
            assert payload["thinking"] == "explicit"
            assert emitter._pending_thinking == "pending"

    @pytest.mark.asyncio
    async def test_non_message_type_skips_save(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-52")
        with (
            patch("streaming.emitter.publish_run_message", new_callable=AsyncMock),
            patch("streaming.emitter.save_message", new_callable=AsyncMock) as mock_save,
        ):
            await emitter.emit_message("Agent", "output", msg_type="stream")
            mock_save.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_publish_failure_keeps_save_independent(self):
        """发布与保存相互解耦：发布失败不得导致消息从 history 中丢失 —
        与 _flush_buffers 的契约一致。"""
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-53")
        with patch("streaming.emitter.publish_run_message", side_effect=Exception("fail")):
            with patch("streaming.emitter.save_message", new_callable=AsyncMock) as mock_save:
                await emitter.emit_message("Agent", "output")
                mock_save.assert_awaited_once()


@pytest.mark.requirement("REQ-RUN-002")
class TestUnknownEvents:
    """未知/无法识别的事件类型测试。"""

    @pytest.mark.asyncio
    async def test_unknown_event_ignored(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-54")
        with patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub:
            await emitter({"event": "on_unknown_event", "data": {"key": "val"}})
            mock_pub.assert_not_awaited()
            assert emitter._message_index == 0


@pytest.mark.requirement("REQ-RUN-002")
class TestEventWithMissingData:
    """data 键缺失或格式错误的事件测试。"""

    @pytest.mark.asyncio
    async def test_on_custom_token_missing_event_key(self):
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-55")
        with patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub:
            await emitter({"data": {"content": "hello"}})
            mock_pub.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_on_tool_start_is_noop(self):
        """on_tool_start 在 graph 层处理（作为 on_custom_thinking）；
        emitter 必须完全忽略该原始事件。"""
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-56")
        with (
            patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub,
            patch("streaming.emitter.save_message", new_callable=AsyncMock) as mock_save,
        ):
            await emitter({"event": "on_tool_start", "data": {"input": "test"}})
            mock_pub.assert_not_awaited()
            mock_save.assert_not_awaited()
            assert emitter._message_index == 0

    @pytest.mark.asyncio
    async def test_on_tool_end_is_noop(self):
        """on_tool_end 在 graph 层处理（作为 on_custom_thinking）；
        emitter 必须完全忽略该原始事件。"""
        from streaming.emitter import StreamEmitter

        emitter = StreamEmitter("run-57")
        with (
            patch("streaming.emitter.publish_run_message", new_callable=AsyncMock) as mock_pub,
            patch("streaming.emitter.save_message", new_callable=AsyncMock) as mock_save,
        ):
            await emitter({"event": "on_tool_end", "data": {"output": "result"}})
            mock_pub.assert_not_awaited()
            mock_save.assert_not_awaited()
            assert emitter._message_index == 0
