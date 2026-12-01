"""不稳定测试（flaky test）检测、重试集成以及可选启用的隔离机制。

本模块提供：
  - ``flaky_test``：结合 ``pytest.mark.flaky`` 与 pytest-rerunfailures 的装饰器。
  - ``--run-flaky``：用于选择运行被隔离的不稳定测试的命令行标志。
  - ``pytest_collection_modifyitems``：默认跳过 ``@pytest.mark.flaky`` 测试。

Usage in test files:
  from tests.conftest_flaky import flaky_test

  @flaky_test(max_runs=5, min_passes=2)
  def test_something():
      ...

隔离策略（见 ``tests/flaky/__init__.py``）：
  1. 用 ``@flaky_test`` 标记不稳定测试并提交工单。
  2. CI 使用 ``--run-flaky`` 运行它们以发现回归问题，同时不阻塞构建。
  3. 在一个冲刺周期内修复根因；验证后移除 ``@flaky_test``。
"""
import asyncio
import time
from collections.abc import Callable
from functools import wraps
from typing import Any, TypeVar

import pytest

F = TypeVar("F", bound=Callable[..., Any])


def pytest_addoption(parser: pytest.Parser) -> None:
    parser.addoption(
        "--run-flaky",
        action="store_true",
        default=False,
        help="Run tests marked as flaky (skipped by default).",
    )


def pytest_collection_modifyitems(config: pytest.Config, items: list[pytest.Item]) -> None:
    if config.getoption("--run-flaky"):
        return
    skip_flaky = pytest.mark.skip(reason="flaky test — use --run-flaky to execute")
    for item in items:
        if item.get_closest_marker("flaky"):
            item.add_marker(skip_flaky)


def flaky_test(max_runs: int = 3, min_passes: int = 1, delay: float = 1):
    """用于将测试标记为不稳定（flaky）并自动重试的装饰器。

    应用 ``pytest.mark.flaky`` 以实现 CI 级别的重试（通过 pytest-rerunfailures），
    同时用进程内重试逻辑包装测试函数作为回退方案。

    Args:
        max_runs: 最大总尝试次数。
        min_passes: 判定测试稳定所需的连续通过次数。
        delay: 每次重试之间等待的秒数。
    """

    def decorator(func: F) -> F:
        marker = pytest.mark.flaky(reruns=max_runs - 1, reruns_delay=delay)

        if asyncio.iscoroutinefunction(func):

            @wraps(func)
            async def async_wrapper(*args: Any, **kwargs: Any) -> Any:
                last_exception: BaseException | None = None
                passes = 0
                for attempt in range(max_runs):
                    try:
                        result = await func(*args, **kwargs)
                        passes += 1
                        if passes >= min_passes:
                            return result
                    except Exception as e:
                        last_exception = e
                        passes = 0
                        if attempt < max_runs - 1:
                            await asyncio.sleep(delay)
                if last_exception:
                    raise last_exception
                return None  # pragma: no cover — unreachable, kept for type checker

            result = marker(async_wrapper)
            return result  # type: ignore[return-value]

        else:

            @wraps(func)
            def sync_wrapper(*args: Any, **kwargs: Any) -> Any:
                last_exception: BaseException | None = None
                passes = 0
                for attempt in range(max_runs):
                    try:
                        result = func(*args, **kwargs)
                        passes += 1
                        if passes >= min_passes:
                            return result
                    except Exception as e:
                        last_exception = e
                        passes = 0
                        if attempt < max_runs - 1:
                            time.sleep(delay)
                if last_exception:
                    raise last_exception
                return None  # pragma: no cover — unreachable, kept for type checker

            result = marker(sync_wrapper)
            return result  # type: ignore[return-value]
