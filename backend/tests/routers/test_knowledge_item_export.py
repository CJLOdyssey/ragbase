"""分块 XLSX 导出：构建器与路由鉴权/字段回归。"""

from __future__ import annotations

import io
import zipfile
from unittest.mock import AsyncMock, MagicMock, patch
from xml.etree import ElementTree

import pytest
from fastapi import HTTPException
from rag.rag_chunk_export import build_chunks_xlsx
from routers.knowledge_items import export_knowledge_item_chunks

pytestmark = pytest.mark.unit

_NS = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}


def _sheet_texts(xlsx: bytes) -> list[str]:
    with zipfile.ZipFile(io.BytesIO(xlsx)) as zf:
        assert "xl/worksheets/sheet1.xml" in zf.namelist()
        root = ElementTree.fromstring(zf.read("xl/worksheets/sheet1.xml"))
    return [node.text or "" for node in root.findall(".//s:t", _NS)]


def test_build_chunks_xlsx_writes_q_a_columns_and_sanitizes_xml():
    xlsx = build_chunks_xlsx(
        [
            ("第一块 & <原文>", ""),
            ("含控制字符\x00与换行\n第二行", ""),
        ]
    )
    texts = _sheet_texts(xlsx)
    assert texts[:2] == ["q", "a"]
    assert "第一块 & <原文>" in texts
    assert "含控制字符与换行\n第二行" in texts


@pytest.mark.asyncio
async def test_export_route_uses_original_text_and_returns_xlsx_attachment():
    item = MagicMock(id="a1", name="产品手册.pdf")
    store = MagicMock()
    store.list_knowledge_item_chunks = AsyncMock(
        side_effect=[
            [
                {
                    "id": "c1",
                    "text": "改写的 QA 文本",
                    "metadata": {"original_text": "原始段落"},
                }
            ],
            [],
        ]
    )
    request = MagicMock()
    with (
        patch("routers.knowledge_items.get_user_id", return_value="u1"),
        patch(
            "routers.knowledge_items.get_knowledge_item_for_user",
            AsyncMock(return_value=item),
        ),
        patch("rag.rag_store.PgVectorStore", return_value=store),
    ):
        response = await export_knowledge_item_chunks("a1", request)

    assert response.media_type == (
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )
    assert "attachment" in response.headers["content-disposition"]
    assert "UTF-8''" in response.headers["content-disposition"]
    texts = _sheet_texts(response.body)
    assert "原始段落" in texts
    assert "改写的 QA 文本" not in texts


@pytest.mark.asyncio
async def test_export_route_returns_404_for_missing_item():
    request = MagicMock()
    with (
        patch("routers.knowledge_items.get_user_id", return_value="u1"),
        patch(
            "routers.knowledge_items.get_knowledge_item_for_user",
            AsyncMock(return_value=None),
        ),
    ):
        with pytest.raises(HTTPException) as exc:
            await export_knowledge_item_chunks("missing", request)
    assert exc.value.status_code == 404
