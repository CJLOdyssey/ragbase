"""知识条目 URL 导入路由测试——SSRF 防护 + 正常路径（单元，mock HTTP）。"""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from routers.knowledge_items import _validate, import_knowledge_item_from_url

pytestmark = pytest.mark.unit


class _FakeRequest:
    def __init__(self, user_id: str = "u1"):
        self._user_id = user_id

    def __getattribute__(self, name: str):
        if name == "_user_id":
            return super().__getattribute__(name)
        raise AttributeError(name)


def _patch_get_user_id(user_id: str = "u1"):
    """Context manager：patch 作用域限定在用例内，杜绝跨测试泄漏。"""
    return patch("routers.knowledge_items.get_user_id", side_effect=lambda request: user_id)


class TestValidate:
    def test_accepts_docx(self):
        assert (
            _validate(
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document", 100
            )
            == "document"
        )

    def test_accepts_xlsx(self):
        assert (
            _validate(
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", 100
            )
            == "document"
        )

    def test_rejects_unknown_type(self):
        from fastapi import HTTPException

        with pytest.raises(HTTPException):
            _validate("application/zip", 100)


class TestImportUrl:
    @pytest.mark.asyncio
    async def test_rejects_non_http_scheme(self):
        with _patch_get_user_id():
            from fastapi import HTTPException

            with pytest.raises(HTTPException):
                await import_knowledge_item_from_url(
                    type("UrlImportIn", (), {"url": "file:///etc/passwd", "name": None})(),
                    _FakeRequest(),
                )

    @pytest.mark.asyncio
    async def test_rejects_loopback_url(self):
        with _patch_get_user_id():
            from fastapi import HTTPException

            with pytest.raises(HTTPException):
                await import_knowledge_item_from_url(
                    type("UrlImportIn", (), {"url": "http://127.0.0.1/x", "name": None})(),
                    _FakeRequest(),
                )

    @pytest.mark.asyncio
    async def test_rejects_private_ip(self):
        with _patch_get_user_id():
            from fastapi import HTTPException

            with pytest.raises(HTTPException):
                await import_knowledge_item_from_url(
                    type("UrlImportIn", (), {"url": "http://10.0.0.8/x", "name": None})(),
                    _FakeRequest(),
                )

    @pytest.mark.asyncio
    async def test_rejects_redirect_to_internal(self):
        """统一安全边界拒绝重定向到私有地址。"""
        with _patch_get_user_id():
            from fastapi import HTTPException

            with patch(
                "routers.knowledge_items.safe_async_request",
                side_effect=ValueError("不允许连接内网或非公网地址"),
            ):
                with pytest.raises(HTTPException):
                    await import_knowledge_item_from_url(
                        type("UrlImportIn", (), {"url": "http://1.1.1.1/doc", "name": None})(),
                        _FakeRequest(),
                    )

    @pytest.mark.asyncio
    async def test_redirect_loop_capped(self):
        """统一安全边界拒绝超过上限的重定向链。"""
        with _patch_get_user_id():
            from fastapi import HTTPException

            with patch(
                "routers.knowledge_items.safe_async_request",
                side_effect=ValueError("重定向次数过多"),
            ):
                with pytest.raises(HTTPException):
                    await import_knowledge_item_from_url(
                        type("UrlImportIn", (), {"url": "http://1.1.1.1/start", "name": None})(),
                        _FakeRequest(),
                    )

    @pytest.mark.asyncio
    async def test_imports_public_url(self):
        with _patch_get_user_id():
            from routers.knowledge_items import KNOWLEDGE_ITEM_DIR

            content = b"# remote doc\ncontent"
            resp = MagicMock()
            resp.status_code = 200
            resp.content = content
            resp.headers = {"content-type": "text/markdown"}
            resp.url = "http://1.1.1.1/doc.md"

            knowledge_item = MagicMock()
            knowledge_item.id = "a1"
            knowledge_item.name = "doc.md"
            knowledge_item.knowledge_item_type = "document"
            knowledge_item.format = "md"
            knowledge_item.size_bytes = len(content)
            knowledge_item.usage_count = 0
            knowledge_item.indexed = False
            knowledge_item.index_error = None
            knowledge_item.knowledge_base_id = None
            knowledge_item.source = "url"
            knowledge_item.source_ref = "http://1.1.1.1/doc.md"
            knowledge_item.tags = []

            with patch(
                "routers.knowledge_items.safe_async_request", new_callable=AsyncMock, return_value=resp
            ) as mock_fetch, patch(
                "routers.knowledge_items.create_knowledge_item", new_callable=AsyncMock, return_value=knowledge_item
            ) as mock_create:
                result = await import_knowledge_item_from_url(
                    type("UrlImportIn", (), {"url": "http://1.1.1.1/doc.md", "name": None})(),
                    _FakeRequest(),
                )
            mock_fetch.assert_awaited_once()
            mock_create.assert_awaited_once()
            assert result.source == "url"
            assert result.source_ref == "http://1.1.1.1/doc.md"

            # 若 mock 路径写入了游离文件则清理
            import contextlib

            with contextlib.suppress(IndexError, OSError):
                list(KNOWLEDGE_ITEM_DIR.glob("u1-*-doc.md"))[0].unlink()
