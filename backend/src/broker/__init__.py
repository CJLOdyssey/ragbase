"""消息基础设施：Celery app + Redis pub/sub 用于流式传输。"""

import asyncio
import contextlib
import inspect
import json
import os
from collections.abc import AsyncIterator
from typing import Any

from celery import Celery
from celery.signals import worker_process_init  # type: ignore[import-untyped]
from core.infra.logging_config import get_logger
from redis.asyncio import Redis as AsyncRedis  # noqa: F401  # 向后兼容再导出

logger = get_logger(__name__)

# ---------------------------------------------------------------------------
# Celery 应用
# ---------------------------------------------------------------------------

BROKER_URL = os.environ.get("CELERY_BROKER_URL", "redis://localhost:6380/0")
RESULT_BACKEND = os.environ.get("CELERY_RESULT_BACKEND", "redis://localhost:6380/0")

celery_app = Celery(
    "backend",
    broker=BROKER_URL,
    backend=RESULT_BACKEND,
)

celery_app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    timezone="Asia/Shanghai",
    enable_utc=True,
    task_track_started=True,
    task_acks_late=True,
    worker_prefetch_multiplier=1,
    task_soft_time_limit=600,
    task_time_limit=900,
)

celery_app.autodiscover_tasks(["tasks"])

# 定期重建索引扫描：捕获索引建立后文件发生变化的知识条目。
celery_app.conf.beat_schedule = {
    "reindex-sweep": {
        "task": "tasks.registry.reindex_sweep",
        "schedule": 300.0,
    },
    # 每小时记录错误预算健康度快照（评分趋势数据源）。
    "health-score-snapshot": {
        "task": "tasks.registry.health_snapshot",
        "schedule": 3600.0,
    },
    # 每小时清理未绑定知识库的知识条目对应的向量分块。
    "purge-orphan-vectors": {
        "task": "tasks.registry.purge_orphan_vectors",
        "schedule": 3600.0,
    },
    # 每小时清理过期的知识库导出归档、导入上传包与错误报告。
    "cleanup-knowledge-transfer": {
        "task": "tasks.registry.cleanup_knowledge_transfer",
        "schedule": 3600.0,
    },
}

def _verify_embedding_dimensions(**_kwargs: Any) -> None:
    """worker 子进程启动时自检向量维度，配置不一致直接拒绝起 worker。"""
    from rag.rag_dimension_guard import verify_embedding_dimensions

    asyncio.run(verify_embedding_dimensions())


# 显式 connect 而不是 @ 装饰器：celery 未提供类型存根，装饰器写法会触发 mypy 报错
worker_process_init.connect(_verify_embedding_dimensions)


# ---------------------------------------------------------------------------
# Redis 发布/订阅
# ---------------------------------------------------------------------------

REDIS_URL = os.environ.get("REDIS_URL", "redis://localhost:6380/0")

# 按事件循环隔离的连接池——Celery prefork worker 会在每个子进程中
# 通过 asyncio.run() 创建新事件循环，因此绑定父进程循环的全局池
# 会失效（"Event loop is closed"）。
#
# 以循环对象为键（而非 id()）：asyncio.run() 每次任务都创建新循环，
# 任务结束后循环被回收，其 id() 可能被
# 下一个任务的循环复用。按 id() 索引会命中旧池，
# 其中的连接属于已关闭的循环 → Redis 调用永久挂起。
# 以循环对象为键并丢弃已消失循环的条目，可同时解决
# 旧池命中和泄漏问题（池上的 socket_timeout 是最后的
# 兜底防护，防止 Redis 挂起但仍保持连接）。
_pools: dict[asyncio.AbstractEventLoop, Any] = {}
CHANNEL_PREFIX = "run:"


def _channel(run_id: str) -> str:
    return f"{CHANNEL_PREFIX}{run_id}"


def get_redis() -> Any:  # returns AsyncRedis
    """返回当前事件循环对应的 AsyncRedis 连接池。

    每个 asyncio 事件循环都有独立的连接池，这样 Celery 的
    prefork 模型（每次 asyncio.run() 调用都会创建新循环）
    才能正常工作。

    当设置了 REDIS_SENTINEL_ENABLED 时，通过 Sentinel 发现
    创建连接；否则回退为直连 REDIS_URL。
    """

    loop = asyncio.get_running_loop()

    # Drop stale pools whose loop is no longer running (loop object identity,
    # NOT id() — id reuse after GC would otherwise hit dead connections).
    stale = [k for k in _pools if k is not loop and (k.is_closed() or not k.is_running())]
    for k in stale:
        _pools.pop(k, None)

    pool = _pools.get(loop)
    if pool is None:
        from core.infra.redis_sentinel import create_redis

        pool = create_redis()
        _pools[loop] = pool
    return pool


async def close_redis() -> None:
    """关闭当前事件循环的 Redis 连接池。"""

    loop = asyncio.get_running_loop()
    pool = _pools.pop(loop, None)
    if pool is not None:
        # Shutdown-path defense: tolerate pools injected by test mocks
        # (MagicMock has no awaitable aclose), never crash teardown.
        close = getattr(pool, "aclose", None)
        if close is not None:
            result = close()
            if inspect.isawaitable(result):
                await result


async def publish_run_message(run_id: str, message: dict[str, Any]) -> None:
    """向某个 run 的 Redis pub/sub 频道发布消息。"""
    r = get_redis()
    await r.publish(_channel(run_id), json.dumps(message, ensure_ascii=False))


async def subscribe_run(run_id: str) -> AsyncIterator[dict[str, Any]]:
    """订阅某个 run 的 pub/sub 频道。

    使用 redis-py 的 pubsub.listen()，并在底层连接上启用
    socket_keepalive，防止防火墙/代理导致 TCP 空闲超时。
    """
    r = get_redis()
    pubsub = r.pubsub()
    try:
        # subscribe inside try: a failing subscribe (pool exhausted) must not
        # leak the pubsub/connection — finally closes it.
        await pubsub.subscribe(_channel(run_id))
        while True:
            try:
                msg = await asyncio.wait_for(
                    pubsub.get_message(ignore_subscribe_messages=True, timeout=None),
                    timeout=60.0,
                )
            except TimeoutError:
                return  # idle keepalive window exhausted — stop the stream
            if msg and msg["type"] == "message":
                data = msg["data"]
                if isinstance(data, str):
                    payload = json.loads(data)
                    yield payload
                    if payload.get("type") == "result":
                        return  # run finished — close the stream
    finally:
        with contextlib.suppress(Exception):
            await pubsub.unsubscribe(_channel(run_id))
        with contextlib.suppress(Exception):
            await pubsub.close()


def _user_channel(user_id: str) -> str:
    return f"user:{user_id}:events"


async def publish_user_event(user_id: str, event: dict[str, Any]) -> None:
    """向某用户的跨客户端事件频道发布领域事件。

    Fail-open：Redis 故障绝不能中断主请求链路。
    """
    try:
        r = get_redis()
        await r.publish(_user_channel(user_id), json.dumps(event, ensure_ascii=False))
    except Exception:
        logger.debug("publish_user_event failed for %s", user_id, exc_info=True)


async def subscribe_user_events(user_id: str) -> AsyncIterator[dict[str, Any]]:
    """产出为 *user_id* 发布的领域事件。调用方取消即可停止。"""
    r = get_redis()
    pubsub = r.pubsub()
    try:
        # subscribe inside try: a failing subscribe (pool exhausted) must not
        # leak the pubsub/connection — finally closes it.
        await pubsub.subscribe(_user_channel(user_id))
        while True:
            try:
                msg = await asyncio.wait_for(
                    pubsub.get_message(ignore_subscribe_messages=True, timeout=None),
                    timeout=60.0,
                )
            except TimeoutError:
                continue  # idle keepalive; connection health-checked by redis-py
            if msg and msg["type"] == "message":
                try:
                    yield json.loads(msg["data"])
                except (TypeError, ValueError):
                    continue
    finally:
        with contextlib.suppress(Exception):
            await pubsub.close()


# ---------------------------------------------------------------------------
# 预订阅缓冲——弥合 Celery 任务启动与
# WebSocket 连接之间的时间差。POST 处理器在返回前订阅，以便
# 早期消息（thinking_stream）不会丢失。
# ---------------------------------------------------------------------------

_buffers: dict[str, list[dict[str, Any]]] = {}
_buffer_tasks: dict[str, asyncio.Task[Any]] = {}


async def buffer_run_messages(run_id: str) -> None:
    """订阅 *run_id* 并将消息累积到内存缓冲区。

    WebSocket 处理器随后调用 :func:`drain_buffer` 回放这些消息。
    返回前同步建立 Redis 订阅，确保不会丢失任何消息
    （尤其是早期的 ``thinking_stream`` 分片）。
    """
    buf: list[dict[str, Any]] = []
    _buffers[run_id] = buf

    try:
        r = get_redis()
        pubsub = r.pubsub()
        await pubsub.subscribe(f"run:{run_id}")
    except Exception:
        # Fail-open: a Redis outage must never 500 the POST /runs request.
        # With the subscription down nothing can be published either, so an
        # empty buffer degrades gracefully (WS drains nothing, run proceeds).
        logger.warning("Redis buffer subscribe failed for run %s; buffering disabled", run_id, exc_info=True)
        return

    async def _worker() -> None:
        try:
            # subscribe() above has already consumed the subscription
            # confirmation, so there is no "subscribe" message to wait for.
            # Listen with an idle timeout — auto-cleanup prevents buffer leaks
            # when the run finishes without a WebSocket connection to drain it.
            #
            # NOTE: get_message() MUST be given timeout=None (blocking). Its
            # default timeout=0 is non-blocking: the outer wait_for would not
            # fire and the loop would busy-spin ~100k iterations/sec, pegging
            # a CPU core for the whole run. timeout=None + wait_for makes the
            # idle timeout fire while health-check PONGs (also returning None)
            # just resume the wait.
            while True:
                try:
                    msg = await asyncio.wait_for(
                        pubsub.get_message(ignore_subscribe_messages=True, timeout=None),
                        timeout=60.0,
                    )
                except TimeoutError:
                    logger.info("Buffer idle timeout for run %s — auto-cleanup", run_id)
                    break
                if msg and msg["type"] == "message":
                    data = msg["data"]
                    if isinstance(data, str):
                        parsed = json.loads(data)
                        logger.info(
                            "Buffer received: type=%s content_len=%d thinking_len=%d",
                            parsed.get("type"),
                            len(parsed.get("content", "")),
                            len(parsed.get("thinking", "")),
                        )
                        buf.append(parsed)
        except asyncio.CancelledError:
            pass
        finally:
            # 始终将 pubsub 连接归还连接池——
            # 否则每次 run 泄漏一个 Redis 连接，直到
            # 连接池（max_connections=20）被耗尽。
            with contextlib.suppress(Exception):
                await pubsub.unsubscribe(f"run:{run_id}")
            with contextlib.suppress(Exception):
                await pubsub.close()
            _buffers.pop(run_id, None)
            _buffer_tasks.pop(run_id, None)

    _buffer_tasks[run_id] = asyncio.create_task(_worker())


def drain_buffer(run_id: str) -> list[dict[str, Any]]:
    """返回并清空 *run_id* 的预订阅缓冲区。"""
    return _buffers.pop(run_id, [])


async def stop_buffer(run_id: str) -> None:
    """取消后台 worker 并丢弃缓冲区。"""
    _buffers.pop(run_id, None)
    task = _buffer_tasks.pop(run_id, None)
    if task is not None:
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await task
