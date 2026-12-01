"""认证类限流在 Redis 故障时的内存降级行为测试。

`_check_rate_limit` 是登录/注册/找回密码等认证接口的限流入口。
历史上 Redis 异常时直接放行（fail-open），等于把限流开关交给了
Redis 的健康状态——攻击者只需让 Redis 短暂不可用即可绕过限流。
这里固化降级语义：Redis 故障时仍按固定窗口计数，超阈值返回 False。
"""

import pytest
from routers.auth.schemas import (
    _MEM_RATE_COUNTERS,
    _check_rate_limit,
    _mem_rate_allowed,
)


class _DeadRedis:
    """模拟 Redis 完全不可用：所有命令抛异常。"""

    async def incr(self, *args, **kwargs):
        raise ConnectionError("redis down")

    async def expire(self, *args, **kwargs):
        raise ConnectionError("redis down")


@pytest.fixture(autouse=True)
def _clear_mem_counters():
    """每个用例前后清空内存计数器，避免用例间串扰。"""
    _MEM_RATE_COUNTERS.clear()
    yield
    _MEM_RATE_COUNTERS.clear()


@pytest.mark.asyncio
async def test_redis_failure_does_not_fail_open():
    """Redis 故障时超过阈值仍被拒绝，而不是放行。"""
    results = [
        await _check_rate_limit(_DeadRedis(), "auth:login:ip:1.2.3.4", 10, 60)
        for _ in range(12)
    ]
    assert all(results[:10]), "阈值内（10 次）应全部放行"
    assert results[10] is False, "第 11 次应被限流"
    assert results[11] is False, "第 12 次应被限流"


@pytest.mark.asyncio
async def test_redis_failure_first_call_allowed():
    """Redis 故障时首次请求仍然放行。"""
    assert await _check_rate_limit(_DeadRedis(), "k1", 1, 60) is True


@pytest.mark.asyncio
async def test_redis_healthy_uses_redis_counter():
    """Redis 健康时走 Redis 计数，不污染内存计数器。"""

    class _LiveRedis:
        def __init__(self):
            self.n = 0

        async def incr(self, key):
            self.n += 1
            return self.n

        async def expire(self, key, window):
            return None

    r = _LiveRedis()
    assert await _check_rate_limit(r, "a", 2, 60) is True
    assert await _check_rate_limit(r, "a", 2, 60) is True
    assert await _check_rate_limit(r, "a", 2, 60) is False
    assert "a" not in _MEM_RATE_COUNTERS, "Redis 健康时不应写入内存计数器"


def test_mem_window_rolls_forward():
    """固定窗口滚动后计数重置。"""
    assert _mem_rate_allowed("w", 1, 60) is True
    assert _mem_rate_allowed("w", 1, 60) is False
    window_start, count = _MEM_RATE_COUNTERS["w"]
    _MEM_RATE_COUNTERS["w"] = (window_start - 60, count)
    assert _mem_rate_allowed("w", 1, 60) is True


def test_mem_keys_are_independent():
    """不同 key 的计数互不影响。"""
    assert _mem_rate_allowed("x", 1, 60) is True
    assert _mem_rate_allowed("x", 1, 60) is False
    assert _mem_rate_allowed("y", 1, 60) is True
