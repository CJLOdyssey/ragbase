"""为每个测试设置时间限制，防止挂起的测试阻塞 CI。

强制执行：
  - 单元测试默认 10 秒。
  - 集成测试和慢速测试 60 秒。
  - ``@pytest.mark.timeout(N)`` 用于为特定测试设置自定义限制。

需要 ``pytest-timeout`` 包。安装命令：pip install pytest-timeout
"""

import pytest


def pytest_configure(config: pytest.Config) -> None:
    config.addinivalue_line(
        "markers",
        "timeout(seconds): override the default test timeout for a specific test",
    )


@pytest.fixture(autouse=True)
def _enforce_test_timeout(request: pytest.FixtureRequest) -> None:
    """根据标记为每个测试应用超时设置。

    优先级（从高到低）：
      1. ``@pytest.mark.timeout(N)`` —— 测试上的显式覆盖。
      2. 命令行 ``--timeout=N`` 标志 —— 若设置，则跳过基于标记的超时（交由 CLI 处理）。
      3. ``@pytest.mark.slow`` 或 ``@pytest.mark.integration`` —— 120 秒。
      4. 默认值 —— 30 秒（单元测试）。

    实际的超时强制由 ``pytest-timeout`` 插件处理；
    此夹具只是应用标记，以便插件识别。
    """
    has_explicit_timeout = request.node.get_closest_marker("timeout") is not None
    if has_explicit_timeout:
        return

    # If --timeout was passed on CLI, defer to that instead of our defaults
    if request.config.option.timeout:
        return

    is_long = (
        request.node.get_closest_marker("slow") is not None
        or request.node.get_closest_marker("integration") is not None
    )
    timeout_seconds = 120 if is_long else 30

    request.node.add_marker(pytest.mark.timeout(timeout_seconds))
