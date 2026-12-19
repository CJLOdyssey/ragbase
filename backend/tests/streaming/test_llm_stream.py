from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage


class TestConvertMessagesToApi:
    def test_system_message(self):
        from streaming.llm_stream import convert_messages_to_api

        msgs = [SystemMessage(content="You are a helpful assistant.")]
        result = convert_messages_to_api(msgs)
        assert result == [{"role": "system", "content": "You are a helpful assistant."}]

    def test_human_message(self):
        from streaming.llm_stream import convert_messages_to_api

        msgs = [HumanMessage(content="Hello!")]
        result = convert_messages_to_api(msgs)
        assert result == [{"role": "user", "content": "Hello!"}]

    def test_ai_message(self):
        from streaming.llm_stream import convert_messages_to_api

        msgs = [AIMessage(content="Hi there!")]
        result = convert_messages_to_api(msgs)
        assert result == [{"role": "assistant", "content": "Hi there!"}]

    def test_mixed_messages(self):
        from streaming.llm_stream import convert_messages_to_api

        msgs = [
            SystemMessage(content="Be helpful."),
            HumanMessage(content="Hi"),
            AIMessage(content="Hello!"),
        ]
        result = convert_messages_to_api(msgs)
        assert len(result) == 3
        assert [m["role"] for m in result] == ["system", "user", "assistant"]

    def test_empty_list(self):
        from streaming.llm_stream import convert_messages_to_api

        assert convert_messages_to_api([]) == []


class TestBuildLlmRequestBody:
    def test_minimal_body(self):
        from streaming.llm_stream import build_llm_request_body

        url, headers, body = build_llm_request_body(
            [{"role": "user", "content": "hello"}],
            model="deepseek-chat",
            api_key="sk-test",
        )
        assert "api.deepseek.com" in url
        assert url.endswith("/chat/completions")
        assert headers["Authorization"] == "Bearer sk-test"
        assert body["model"] == "deepseek-chat"
        assert body["stream"] is True
        assert body["thinking"] == {"type": "enabled"}

    def test_custom_base_url(self):
        from streaming.llm_stream import build_llm_request_body

        url, headers, body = build_llm_request_body(
            [{"role": "user", "content": "hi"}],
            model="gpt-4",
            api_key="sk-xxx",
            base_url="https://api.openai.com/v1",
        )
        assert url == "https://api.openai.com/v1/chat/completions"
        assert "thinking" not in body

    def test_custom_temperature_max_tokens(self):
        from streaming.llm_stream import build_llm_request_body

        url, headers, body = build_llm_request_body(
            [{"role": "user", "content": "hi"}],
            model="deepseek-chat",
            api_key="sk-test",
            temperature=0.1,
            max_tokens=1024,
        )
        assert body["temperature"] == 0.1
        assert body["max_tokens"] == 1024

    def test_default_max_tokens_within_common_provider_limit(self):
        # 65536 超过 SiliconFlow Qwen 模型的 max_seq_len（32768）→ 400。
        # 默认值必须适配主流服务商（DeepSeek/Qwen/Groq/OpenRouter）。
        from streaming.llm_stream import build_llm_request_body

        url, headers, body = build_llm_request_body(
            [{"role": "user", "content": "hi"}],
            model="Qwen/Qwen3-8B",
            api_key="sk-test",
        )
        assert body["max_tokens"] <= 16384


class _MockStreamCtx:
    def __init__(self, sse_lines, status_code=200):
        self.status_code = status_code
        self._sse_lines = sse_lines

    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return None

    async def aiter_lines(self):
        for line in self._sse_lines:
            yield line

    async def aread(self):
        return b"error body"

    def raise_for_status(self):
        if self.status_code != 200:
            raise httpx.HTTPStatusError("error", request=MagicMock(), response=MagicMock())


class _MockClientCtx:
    def __init__(self, sse_lines, status_code=200):
        self._sse_lines = sse_lines
        self._status_code = status_code

    def stream(self, method, url, headers=None, json=None):
        return _MockStreamCtx(self._sse_lines, self._status_code)

    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return None


class TestStreamLlmResponse:
    @pytest.mark.asyncio
    async def test_streams_content_chunks(self):
        from streaming.llm_stream import stream_llm_response

        sse_lines = [
            'data: {"choices":[{"delta":{"content":"Hello"},"finish_reason":null}]}',
            'data: {"choices":[{"delta":{"content":" world"},"finish_reason":null}]}',
            'data: {"choices":[{"delta":{"content":""},"finish_reason":"stop","usage":{"input_tokens":10,"output_tokens":5}}]}',
            "data: [DONE]",
        ]

        with patch("httpx.AsyncClient", return_value=_MockClientCtx(sse_lines)):
            content, thinking, finish_reason, usage = await stream_llm_response(
                "https://api.deepseek.com/chat/completions",
                {"Authorization": "Bearer sk-test"},
                {"model": "deepseek-chat", "messages": []},
            )
        assert "".join(content) == "Hello world"
        assert thinking == []
        assert finish_reason == "stop"

    @pytest.mark.asyncio
    async def test_streams_reasoning_content(self):
        from streaming.llm_stream import stream_llm_response

        sse_lines = [
            'data: {"choices":[{"delta":{"reasoning_content":"Let me think"},"finish_reason":null}]}',
            'data: {"choices":[{"delta":{"content":"Answer"},"finish_reason":"stop"}]}',
            "data: [DONE]",
        ]

        with patch("httpx.AsyncClient", return_value=_MockClientCtx(sse_lines)):
            content, thinking, finish_reason, usage = await stream_llm_response(
                "https://api.deepseek.com/chat/completions",
                {"Authorization": "Bearer sk-test"},
                {"model": "deepseek-chat", "messages": []},
            )
        assert "".join(thinking) == "Let me think"
        assert "".join(content) == "Answer"
        assert finish_reason == "stop"

    @pytest.mark.asyncio
    async def test_reasoning_content_sliced_think_tags_stripped(self):
        """GLM-Z1 的 reasoning_content 将 <think> 包裹内容切片到多个 token 块中。"""
        from streaming.llm_stream import stream_llm_response

        sse_lines = [
            'data: {"choices":[{"delta":{"reasoning_content":"\\n<th"},"finish_reason":null}]}',
            'data: {"choices":[{"delta":{"reasoning_content":"ink>\\n推理过程"},"finish_reason":null}]}',
            'data: {"choices":[{"delta":{"reasoning_content":"</think>"},"finish_reason":null}]}',
            'data: {"choices":[{"delta":{"content":"正式回答"},"finish_reason":"stop"}]}',
            "data: [DONE]",
        ]

        with patch("httpx.AsyncClient", return_value=_MockClientCtx(sse_lines)):
            content, thinking, finish_reason, usage = await stream_llm_response(
                "https://api.siliconflow.cn/v1/chat/completions",
                {"Authorization": "Bearer sk-test"},
                {"model": "THUDM/GLM-Z1-9B-0414", "messages": []},
            )
        assert "".join(thinking) == "推理过程"
        assert "".join(content) == "正式回答"

    @pytest.mark.asyncio
    async def test_strips_think_wrappers_from_reasoning_content(self):
        """SiliconFlow 用 <think> 包裹 GLM-Z1 的 reasoning_content；需将其去除。"""
        from streaming.llm_stream import stream_llm_response

        sse_lines = [
            'data: {"choices":[{"delta":{"reasoning_content":"<think>推理过程</think>"},"finish_reason":null}]}',
            'data: {"choices":[{"delta":{"content":"正式回答"},"finish_reason":"stop"}]}',
            "data: [DONE]",
        ]

        with patch("httpx.AsyncClient", return_value=_MockClientCtx(sse_lines)):
            content, thinking, finish_reason, usage = await stream_llm_response(
                "https://api.siliconflow.cn/v1/chat/completions",
                {"Authorization": "Bearer sk-test"},
                {"model": "THUDM/GLM-Z1-9B-0414", "messages": []},
            )
        assert "".join(thinking) == "推理过程"
        assert "".join(content) == "正式回答"

    @pytest.mark.asyncio
    async def test_splits_think_tags_from_content(self):
        """GLM-Z1 系列模型在 content 中内联输出 <think>；需拆分为 thinking。"""
        from streaming.llm_stream import stream_llm_response

        sse_lines = [
            'data: {"choices":[{"delta":{"content":"<think>用户问"},"finish_reason":null}]}',
            'data: {"choices":[{"delta":{"content":"首都，需要回答北京。"},"finish_reason":null}]}',
            'data: {"choices":[{"delta":{"content":"</think>中国的首都是北京。"},"finish_reason":"stop"}]}',
            "data: [DONE]",
        ]

        with patch("httpx.AsyncClient", return_value=_MockClientCtx(sse_lines)):
            content, thinking, finish_reason, usage = await stream_llm_response(
                "https://api.siliconflow.cn/v1/chat/completions",
                {"Authorization": "Bearer sk-test"},
                {"model": "THUDM/GLM-Z1-9B-0414", "messages": []},
            )
        assert "".join(thinking) == "用户问首都，需要回答北京。"
        assert "".join(content) == "中国的首都是北京。"
        assert finish_reason == "stop"

    @pytest.mark.asyncio
    async def test_think_without_reasoning_content_ordering(self):
        """think 标签内的内容路由到 thinking 流，绝不进入 content。"""
        from streaming.llm_stream import stream_llm_response

        sse_lines = [
            'data: {"choices":[{"delta":{"content":"<think>推理过程</think>正式回答"},"finish_reason":"stop"}]}',
            "data: [DONE]",
        ]

        with patch("httpx.AsyncClient", return_value=_MockClientCtx(sse_lines)):
            content, thinking, finish_reason, usage = await stream_llm_response(
                "https://api.siliconflow.cn/v1/chat/completions",
                {"Authorization": "Bearer sk-test"},
                {"model": "THUDM/GLM-Z1-9B-0414", "messages": []},
            )
        assert "".join(thinking) == "推理过程"
        assert "".join(content) == "正式回答"

    @pytest.mark.asyncio
    async def test_skips_non_data_lines(self):
        from streaming.llm_stream import stream_llm_response

        sse_lines = [
            ":comment line",
            "event: custom",
            'data: {"choices":[{"delta":{"content":"hi"},"finish_reason":null}]}',
            "data: [DONE]",
        ]

        with patch("httpx.AsyncClient", return_value=_MockClientCtx(sse_lines)):
            content, thinking, finish_reason, usage = await stream_llm_response(
                "https://api.deepseek.com/chat/completions",
                {"Authorization": "Bearer sk-test"},
                {"model": "deepseek-chat", "messages": []},
            )
        assert "".join(content) == "hi"

    @pytest.mark.asyncio
    async def test_handles_json_decode_error(self):
        from streaming.llm_stream import stream_llm_response

        sse_lines = [
            "data: {invalid json",
            'data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}',
            "data: [DONE]",
        ]

        with patch("httpx.AsyncClient", return_value=_MockClientCtx(sse_lines)):
            content, thinking, finish_reason, usage = await stream_llm_response(
                "https://api.deepseek.com/chat/completions",
                {"Authorization": "Bearer sk-test"},
                {"model": "deepseek-chat", "messages": []},
            )
        assert "".join(content) == "ok"

    @pytest.mark.asyncio
    async def test_calls_stream_callback(self):
        from streaming.llm_stream import stream_llm_response

        callback = AsyncMock()
        sse_lines = [
            'data: {"choices":[{"delta":{"content":"A"},"finish_reason":null}]}',
            'data: {"choices":[{"delta":{"content":"B"},"finish_reason":"stop"}]}',
            "data: [DONE]",
        ]

        with patch("httpx.AsyncClient", return_value=_MockClientCtx(sse_lines)):
            await stream_llm_response(
                "https://api.deepseek.com/chat/completions",
                {"Authorization": "Bearer sk-test"},
                {"model": "deepseek-chat", "messages": []},
                stream_cb=callback,
            )
        assert callback.await_count == 2

    @pytest.mark.asyncio
    async def test_raises_on_http_error(self):
        from streaming.llm_stream import stream_llm_response

        sse_lines = ["data: [DONE]"]

        with (
            patch("httpx.AsyncClient", return_value=_MockClientCtx(sse_lines, status_code=401)),
            pytest.raises(httpx.HTTPStatusError),
        ):
            await stream_llm_response(
                "https://api.deepseek.com/chat/completions",
                {"Authorization": "Bearer sk-test"},
                {"model": "deepseek-chat", "messages": []},
            )

    @pytest.mark.asyncio
    async def test_skips_chunk_with_no_choices(self):
        from streaming.llm_stream import stream_llm_response

        sse_lines = [
            'data: {"choices":[],"finish_reason":null}',
            'data: {"choices":[{"delta":{"content":"hi"},"finish_reason":"stop"}]}',
            "data: [DONE]",
        ]
        with patch("httpx.AsyncClient", return_value=_MockClientCtx(sse_lines)):
            content, thinking, finish_reason, usage = await stream_llm_response(
                "https://api.deepseek.com/chat/completions",
                {"Authorization": "Bearer sk-test"},
                {"model": "deepseek-chat", "messages": []},
            )
        assert "".join(content) == "hi"

    @pytest.mark.asyncio
    async def test_tagless_reasoning_streams_realtime_before_content(self):
        """DeepSeek 的 reasoning_content 不含 <think>：有界标签等待结束后
        必须实时流式输出（thinking 事件先于 content）。"""
        from streaming.llm_stream import stream_llm_response

        callback = AsyncMock()
        sse_lines = [
            'data: {"choices":[{"delta":{"reasoning_content":"这是一段超过十六个字符的深度思考过程文本"},"finish_reason":null}]}',
            'data: {"choices":[{"delta":{"reasoning_content":"继续思考更多"},"finish_reason":null}]}',
            'data: {"choices":[{"delta":{"content":"Answer"},"finish_reason":"stop"}]}',
            "data: [DONE]",
        ]
        with patch("httpx.AsyncClient", return_value=_MockClientCtx(sse_lines)):
            content, thinking, finish_reason, usage = await stream_llm_response(
                "https://api.deepseek.com/chat/completions",
                {"Authorization": "Bearer sk-test"},
                {"model": "deepseek-chat", "messages": []},
                stream_cb=callback,
            )
        assert "".join(thinking) == "这是一段超过十六个字符的深度思考过程文本继续思考更多"
        assert "".join(content) == "Answer"
        # 实时性：thinking 事件先于 content 事件发出（未被 hold 到流结束）
        events = [c.args[0]["event"] for c in callback.call_args_list]
        assert events.index("on_custom_thinking") < events.index("on_custom_token")

    @pytest.mark.asyncio
    async def test_calls_callback_for_reasoning_content(self):
        from streaming.llm_stream import stream_llm_response

        callback = AsyncMock()
        sse_lines = [
            'data: {"choices":[{"delta":{"reasoning_content":"Let me think..."},"finish_reason":null}]}',
            'data: {"choices":[{"delta":{"content":"Answer"},"finish_reason":"stop"}]}',
            "data: [DONE]",
        ]
        with patch("httpx.AsyncClient", return_value=_MockClientCtx(sse_lines)):
            await stream_llm_response(
                "https://api.deepseek.com/chat/completions",
                {"Authorization": "Bearer sk-test"},
                {"model": "deepseek-chat", "messages": []},
                stream_cb=callback,
            )
        callback.assert_any_call({"event": "on_custom_thinking", "data": {"content": "Let me think..."}})

    @pytest.mark.asyncio
    async def test_stream_line_guard_truncates(self):
        """行数守卫：超限截断视为完成，防止失控输出无限挂起 worker。"""
        from streaming.llm_stream import stream_llm_response

        sse_lines = [
            f'data: {{"choices":[{{"delta":{{"content":"t{i}"}},"finish_reason":null}}]}}'
            for i in range(10)
        ]
        with (
            patch("streaming.llm_stream._MAX_STREAM_LINES", 5),
            patch("httpx.AsyncClient", return_value=_MockClientCtx(sse_lines)),
        ):
            content, thinking, finish_reason, usage = await stream_llm_response(
                "https://api.siliconflow.cn/v1/chat/completions",
                {"Authorization": "Bearer sk-test"},
                {"model": "THUDM/GLM-Z1-9B-0414", "messages": []},
            )
        # 10 行内容仅前 5 行被消费（第 6 行触发 guard break）。
        assert "".join(content) == "t0t1t2t3t4"

    @pytest.mark.asyncio
    async def test_unclosed_think_tag_flushed_on_finish(self):
        """尾部未闭合 think 标签：finish() 刷新为 thinking（防丢失推理链）。"""
        from streaming.llm_stream import stream_llm_response

        # 与 splitters.ThinkTagSplitter 的标签保持一致（\x3c 转义避免
        # 编辑器/渲染层对尖括号标签的歧义）。
        think_open = "\x3cthink\x3e"
        callback = AsyncMock()
        sse_lines = [
            'data: {"choices":[{"delta":{"content":"' + think_open + '未闭合推理"}, "finish_reason":"stop"}]}',
            "data: [DONE]",
        ]
        with patch("httpx.AsyncClient", return_value=_MockClientCtx(sse_lines)):
            content, thinking, finish_reason, usage = await stream_llm_response(
                "https://api.siliconflow.cn/v1/chat/completions",
                {"Authorization": "Bearer sk-test"},
                {"model": "THUDM/GLM-Z1-9B-0414", "messages": []},
                stream_cb=callback,
            )
        assert "".join(thinking) == "未闭合推理"
        assert "".join(content) == ""
        callback.assert_any_call(
            {"event": "on_custom_thinking", "data": {"content": "未闭合推理"}}
        )
