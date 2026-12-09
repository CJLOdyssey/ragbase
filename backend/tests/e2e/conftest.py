"""E2E-only fixtures. 限流清理仅在 e2e 目录生效，避免单元测试被额外 Redis 调用拖慢。"""

import pytest
from tests.conftest import _clear_rate_limits


@pytest.fixture(autouse=True)
def _fresh_rate_limit() -> None:
    _clear_rate_limits()
