"""backend/core/models.py 的补充测试——覆盖未命中行的边界情况。"""


class TestSessionDetailResponse:
    def test_defaults(self):
        from core.models import SessionDetailResponse

        resp = SessionDetailResponse(
            id="s1",
            title="Test",
        )
        assert resp.runs == []
        assert resp.memories == []
