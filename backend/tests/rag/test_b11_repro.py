"""B11 复现：混合检索必须区分余弦相似度、词法相似度与融合分。

改前三者共用一个 `similarity` 字段，0.3 的余弦和 0.3 的 pg_trgm 分数
被当成同一把尺子展示，阈值与调参失去可比性。
"""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from rag.rag_store import PgVectorStore


class _Ctx:
    def __init__(self, session):
        self._session = session

    async def __aenter__(self):
        return self._session

    async def __aexit__(self, *args):
        return False


def _row(chunk_id: str, sim: float):
    # 与真实驱动一致：按位置取值
    return (chunk_id, f"text-{chunk_id}", [], "s1", None, None, {}, sim)


def _result(rows):
    result = MagicMock()
    result.fetchall.return_value = rows
    return result


@pytest.mark.asyncio
async def test_hybrid_keeps_three_scores():
    """混合检索结果必须同时带三路分数，且排序看融合分。"""
    store = PgVectorStore()
    session = AsyncMock()
    vec = _result([_row("a", 0.92), _row("b", 0.41)])
    lex = _result([_row("b", 0.55), _row("c", 0.33)])
    session.execute = AsyncMock(side_effect=[None, vec, None, lex])

    with patch("core.infra.database.get_session_factory", return_value=lambda: _Ctx(session)):
        with patch.object(PgVectorStore, "_ensure_table", new=AsyncMock()):
            rows = await store.search(
                [0.1] * 1024, "postgres 向量检索", user_id="u1", top_k=5
            )

    by_id = {r["id"]: r for r in rows}
    assert by_id["a"]["vector_similarity"] == 0.92
    assert "lexical_similarity" not in by_id["a"] or by_id["a"]["lexical_similarity"] is None
    assert by_id["b"]["vector_similarity"] == 0.41
    assert by_id["b"]["lexical_similarity"] == 0.55
    assert by_id["c"]["lexical_similarity"] == 0.33
    for row in rows:
        assert row["rrf_score"] == row["score"]
    assert [r["id"] for r in rows] == ["b", "a", "c"]
