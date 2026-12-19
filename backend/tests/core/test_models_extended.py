"""backend/core/models.py 的补充测试——覆盖未命中行的边界情况。"""

from datetime import UTC, datetime

import pytest
from pydantic import ValidationError


class TestMessageValidation:
    def test_content_not_empty_rejects_whitespace(self):
        from core.models import Message

        with pytest.raises(ValidationError, match="must not be empty"):
            Message(role="assistant", content="   ")

    def test_content_not_empty_rejects_empty_string(self):
        from core.models import Message

        with pytest.raises(ValidationError, match="must not be empty"):
            Message(role="assistant", content="")

    def test_content_not_empty_strips_whitespace(self):
        from core.models import Message

        msg = Message(role="assistant", content="  hello  ")
        assert msg.content == "hello"

    def test_content_not_empty_accepts_non_empty(self):
        from core.models import Message

        msg = Message(role="assistant", content="valid content")
        assert msg.content == "valid content"


class TestMemoryEntryItemValidation:
    def test_content_type_pattern_validation(self):
        from core.models import MemoryEntryItem

        with pytest.raises(ValidationError):
            MemoryEntryItem(
                id="m1",
                agent_role="pm",
                content_type="invalid_type",
                summary="test",
                details="test",
                created_at=datetime.now(UTC),
            )

    def test_content_type_accepts_valid(self):
        from core.models import MemoryEntryItem

        for valid_type in ("pm_document", "code", "review", "decision"):
            item = MemoryEntryItem(
                id="m1",
                agent_role="pm",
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
