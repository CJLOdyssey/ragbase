"""subscribe_run、close_redis 边界情况和环境变量覆盖的测试。"""

import json
from unittest.mock import AsyncMock, MagicMock, patch

import pytest


class TestSubscribeRun:
    @patch("broker.get_redis")
    @pytest.mark.asyncio
    async def test_yields_messages_from_pubsub(self, mock_get_redis):
        from broker import subscribe_run

        mock_redis = MagicMock()
        mock_pubsub = AsyncMock()

        msg1 = {"type": "message", "data": json.dumps({"type": "text", "content": "hi"})}
        msg2 = {"type": "message", "data": json.dumps({"type": "stream", "content": "ok"})}

        # get_message() 产出流后“阻塞”直到空闲
        # 超时触发——对应 subscribe_run 的 wait_for(60s) 守卫。
        mock_pubsub.get_message = AsyncMock(side_effect=[msg1, msg2, TimeoutError])
        mock_pubsub.unsubscribe = AsyncMock()
        mock_pubsub.close = AsyncMock()
        mock_redis.pubsub.return_value = mock_pubsub
        mock_get_redis.return_value = mock_redis

        results = [m async for m in subscribe_run("r1")]
        assert results == [
            {"type": "text", "content": "hi"},
            {"type": "stream", "content": "ok"},
        ]
        mock_pubsub.subscribe.assert_awaited_once_with("run:r1")

    @patch("broker.get_redis")
    @pytest.mark.asyncio
    async def test_no_messages_yields_nothing(self, mock_get_redis):
        from broker import subscribe_run

        mock_redis = MagicMock()
        mock_pubsub = AsyncMock()

        mock_pubsub.get_message = AsyncMock(side_effect=TimeoutError)
        mock_pubsub.unsubscribe = AsyncMock()
        mock_pubsub.close = AsyncMock()
        mock_redis.pubsub.return_value = mock_pubsub
        mock_get_redis.return_value = mock_redis

        results = [m async for m in subscribe_run("r2")]
        assert results == []

    @patch("broker.get_redis")
    @pytest.mark.asyncio
    async def test_skips_non_message_types(self, mock_get_redis):
        from broker import subscribe_run

        mock_redis = MagicMock()
        mock_pubsub = AsyncMock()

        # 订阅确认由 ignore_subscribe_messages 丢弃；
        # 只有真实消息到达生成器。
        msg = {"type": "message", "data": json.dumps({"type": "done"})}

        mock_pubsub.get_message = AsyncMock(side_effect=[msg, TimeoutError])
        mock_pubsub.unsubscribe = AsyncMock()
        mock_pubsub.close = AsyncMock()
        mock_redis.pubsub.return_value = mock_pubsub
        mock_get_redis.return_value = mock_redis

        results = [m async for m in subscribe_run("r3")]
        assert results == [{"type": "done"}]

    @patch("broker.get_redis")
    @pytest.mark.asyncio
    async def test_skips_non_string_data(self, mock_get_redis):
        from broker import subscribe_run

        mock_redis = MagicMock()
        mock_pubsub = AsyncMock()

        msg_bytes = {"type": "message", "data": b"\x00\x01"}

        mock_pubsub.get_message = AsyncMock(side_effect=[msg_bytes, TimeoutError])
        mock_pubsub.unsubscribe = AsyncMock()
        mock_pubsub.close = AsyncMock()
        mock_redis.pubsub.return_value = mock_pubsub
        mock_get_redis.return_value = mock_redis

        results = [m async for m in subscribe_run("r4")]
        assert results == []

    @patch("broker.get_redis")
    @pytest.mark.asyncio
    async def test_stops_stream_after_result(self, mock_get_redis):
        from broker import subscribe_run

        mock_redis = MagicMock()
        mock_pubsub = AsyncMock()

        result_msg = {
            "type": "message",
            "data": json.dumps({"type": "result", "content": "fin"}),
        }
        trailing = {
            "type": "message",
            "data": json.dumps({"type": "text", "content": "late"}),
        }

        mock_pubsub.get_message = AsyncMock(side_effect=[result_msg, trailing, TimeoutError])
        mock_pubsub.unsubscribe = AsyncMock()
        mock_pubsub.close = AsyncMock()
        mock_redis.pubsub.return_value = mock_pubsub
        mock_get_redis.return_value = mock_redis

        results = [m async for m in subscribe_run("r7")]
        assert results == [{"type": "result", "content": "fin"}]
        # 收到结果后流关闭——尾部消息不会被消费
        assert mock_pubsub.get_message.await_count == 1
        mock_pubsub.unsubscribe.assert_awaited_once_with("run:r7")
        mock_pubsub.close.assert_awaited_once()

    @patch("broker.get_redis")
    @pytest.mark.asyncio
    async def test_idle_timeout_closes_stream(self, mock_get_redis):
        from broker import subscribe_run

        mock_redis = MagicMock()
        mock_pubsub = AsyncMock()

        mock_pubsub.get_message = AsyncMock(side_effect=TimeoutError)
        mock_pubsub.unsubscribe = AsyncMock()
        mock_pubsub.close = AsyncMock()
        mock_redis.pubsub.return_value = mock_pubsub
        mock_get_redis.return_value = mock_redis

        results = [m async for m in subscribe_run("r8")]
        assert results == []
        mock_pubsub.unsubscribe.assert_awaited_once_with("run:r8")
        mock_pubsub.close.assert_awaited_once()

    @patch("broker.get_redis")
    @pytest.mark.asyncio
    async def test_unsubscribes_and_closes_in_finally(self, mock_get_redis):
        from broker import subscribe_run

        mock_redis = MagicMock()
        mock_pubsub = AsyncMock()

        mock_pubsub.get_message = AsyncMock(
            side_effect=[
                {"type": "message", "data": json.dumps({"a": 1})},
                TimeoutError,
            ]
        )
        mock_pubsub.unsubscribe = AsyncMock()
        mock_pubsub.close = AsyncMock()
        mock_redis.pubsub.return_value = mock_pubsub
        mock_get_redis.return_value = mock_redis

        results = [m async for m in subscribe_run("r5")]
        assert len(results) == 1
        mock_pubsub.unsubscribe.assert_awaited_once_with("run:r5")
        mock_pubsub.close.assert_awaited_once()

    @patch("broker.get_redis")
    @pytest.mark.asyncio
    async def test_finally_survives_unsubscribe_error(self, mock_get_redis):
        from broker import subscribe_run

        mock_redis = MagicMock()
        mock_pubsub = AsyncMock()

        mock_pubsub.get_message = AsyncMock(
            side_effect=[
                {"type": "message", "data": json.dumps({"x": 1})},
                TimeoutError,
            ]
        )
        mock_pubsub.unsubscribe = AsyncMock(side_effect=RuntimeError("gone"))
        mock_pubsub.close = AsyncMock()
        mock_redis.pubsub.return_value = mock_pubsub
        mock_get_redis.return_value = mock_redis

        results = [m async for m in subscribe_run("r6")]
        assert results == [{"x": 1}]
        mock_pubsub.close.assert_awaited_once()


class TestCloseRedisEdgeCases:
    @patch("broker.get_redis")
    @pytest.mark.asyncio
    async def test_close_redis_no_pool_does_not_raise(self, mock_get_redis):
        from broker import _pools, close_redis

        _pools.clear()
        loop = MagicMock()
        with patch("broker.asyncio.get_running_loop", return_value=loop):
            await close_redis()

    @patch("broker.get_redis")
    @pytest.mark.asyncio
    async def test_close_redis_different_loop_does_not_affect_other(self, mock_get_redis):
        from broker import _pools, close_redis

        _pools.clear()
        loop_a = MagicMock()
        loop_b = MagicMock()
        pool_a = AsyncMock()
        pool_b = AsyncMock()
        _pools[loop_a] = pool_a
        _pools[loop_b] = pool_b

        with patch("broker.asyncio.get_running_loop", return_value=loop_a):
            await close_redis()

        assert loop_a not in _pools
        assert loop_b in _pools
        pool_a.aclose.assert_awaited_once()
        pool_b.aclose.assert_not_awaited()

        _pools.pop(loop_b, None)


class TestEnvVarOverrides:
    """环境变量覆盖测试必须在撤销 env 补丁之后再恢复模块状态。

    importlib.reload() 在重载时会重新读取 os.environ。若在覆盖仍生效时
    重载，会永久污染模块常量
    （REDIS_URL/BROKER_URL/RESULT_BACKEND），影响同一 worker 上
    后续所有测试——这是一种潜在的顺序依赖抖动。下面的 autouse fixture
    会在每个测试后用已恢复的环境再重载一次。
    """

    @pytest.fixture(autouse=True)
    def _restore_module(self):
        yield
        import importlib

        import broker as broker_mod

        importlib.reload(broker_mod)

    def test_redis_url_env_override(self):
        with patch.dict("os.environ", {"REDIS_URL": "redis://env-host:9999/1"}):
            import importlib

            import broker as broker_mod

            importlib.reload(broker_mod)
            assert broker_mod.REDIS_URL == "redis://env-host:9999/1"

    def test_celery_broker_url_env_override(self):
        with patch.dict("os.environ", {"CELERY_BROKER_URL": "redis://broker-host:6380/2"}):
            import importlib

            import broker as broker_mod

            importlib.reload(broker_mod)
            assert broker_mod.BROKER_URL == "redis://broker-host:6380/2"

    def test_result_backend_env_override(self):
        with patch.dict("os.environ", {"CELERY_RESULT_BACKEND": "redis://result-host:6381/3"}):
            import importlib

            import broker as broker_mod

            importlib.reload(broker_mod)
            assert broker_mod.RESULT_BACKEND == "redis://result-host:6381/3"
