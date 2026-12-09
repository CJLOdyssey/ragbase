"""P9 错误码存在性检查。"""

import pytest
from core.error_codes import ErrorCode


@pytest.mark.unit
def test_p9_error_codes_exist() -> None:
    assert ErrorCode.KNOWLEDGE_ITEM_NOT_FOUND.value == "KNOWLEDGE_ITEM_001"
    assert ErrorCode.TEMPLATE_NOT_FOUND.value == "COMPOSE_001"
    assert ErrorCode.GENERATION_LIMIT.value == "GEN_001"
