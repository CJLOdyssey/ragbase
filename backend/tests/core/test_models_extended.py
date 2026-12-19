"""backend/core/models.py 的补充测试——覆盖未命中行的边界情况。"""

from datetime import UTC, datetime

import pytest
from pydantic import ValidationError


class TestMemoryEntryItemValidation:
    def test_content_type_pattern_validation(self):
        from core.models import MemoryEntryItem

        with pytest.raises(ValidationError):
            MemoryEntryItem(
                id="m1",
                role="assistant",
                content_type="invalid_type",
                summary="test",
                details="test",
                created_at=datetime.now(UTC),
            )

    def test_content_type_accepts_valid(self):
        from core.models import MemoryEntryItem

        for valid_type in ("content", "decision"):
            item = MemoryEntryItem(
                id="m1",
                role="assistant",
                content_type=valid_type,
                summary="test",
                details="test",
                created_at=datetime.now(UTC),
            )
            assert item.content_type == valid_type


class TestSessionDetailResponse:
    def test_defaults(self):
        from core.models import SessionDetailResponse

        resp = SessionDetailResponse(
            id="s1",
            title="Test",
        )
        assert resp.runs == []
        assert resp.memories == []
