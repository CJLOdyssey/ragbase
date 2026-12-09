"""vector_chunks 读写语句必须落在独立 embed_model 列上。

改前这些语句用 ``metadata->>'embed_model'``，规划器无法用索引覆盖，
只能回表取 JSONB。以下用例抓取真正下发的 SQL 文本做断言。
"""

import os
from contextlib import contextmanager
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from rag.rag_chunking import Chunk
from rag.rag_store import PgVectorStore


class _Ctx:
    """产出 mock session 的异步上下文管理器。"""

    def __init__(self, session: AsyncMock):
        self._session = session

    async def __aenter__(self):
        return self._session

    async def __aexit__(self, *args):
        return False


@contextmanager
def _patch_db(session: AsyncMock):
    with (
        patch("core.infra.database.get_session_factory", return_value=lambda: _Ctx(session)),
        patch("rag.rag_store.ensure_vector_schema", new=AsyncMock()),
    ):
        yield


def _sql_list(session: AsyncMock) -> list[str]:
    """取出所有下发语句的首个位置参数（SQL 文本）。"""
    return [str(call.args[0]) for call in session.execute.await_args_list]


@pytest.mark.asyncio
@pytest.mark.skipif(
    not os.environ.get("LIVE_DATABASE_URL"),
    reason="PostgreSQL-specific write test requires LIVE_DATABASE_URL",
)
async def test_add_writes_embed_model_column():
    """写入语句应带 embed_model 列，且取值为 metadata 中的模型名。"""
    session = AsyncMock()
    session.execute = AsyncMock(return_value=MagicMock())
    store = PgVectorStore()

    chunk = Chunk(
        id="c1",
        text="分块",
        session_id="s1",
        run_id=None,
        tags=[],
        embedding=[0.1] * 1024,
        metadata={"knowledge_item_id": "a1", "embed_model": "bge-m3"},
    )
    # schema 初始化属于 PostgreSQL 环境；本用例只验证实际写入 SQL 与批量参数。
    with _patch_db(session):
        await store.add([chunk], user_id="u1")

    insert_calls = [
        call for call in session.execute.await_args_list
        if "INSERT INTO vector_chunks" in str(call.args[0])
    ]
    assert len(insert_calls) == 1
    sql = str(insert_calls[0].args[0])
    assert "embed_model" in sql
    params = insert_calls[0].args[1]
    assert params[0]["em"] == "bge-m3"


@pytest.mark.asyncio
async def test_search_filters_by_embed_model_column():
    """检索过滤应走 embed_model 列，而不是 JSONB 表达式。"""
    session = AsyncMock()
    result = MagicMock()
    result.fetchall.return_value = []
    # 首次调用用于设置 HNSW 参数，其余返回检索结果
    session.execute = AsyncMock(side_effect=[None, result])
    store = PgVectorStore()

    with _patch_db(session):
        await store.search(
            [0.1] * 1024,
            "查询",
            user_id="u1",
            method="semantic",
            embed_model="bge-m3",
            embed_model_filter=True,
        )

    # 最后一条是向量分支的检索语句
    sql = _sql_list(session)[-1]
    assert "embed_model = :em" in sql
    assert "metadata->>'embed_model'" not in sql


@pytest.mark.asyncio
async def test_embed_model_groups_uses_column():
    """模型分组查询应直接读列，避免回表读 JSONB。"""
    session = AsyncMock()
    result = MagicMock()
    result.fetchall.return_value = [("bge-m3",)]
    session.execute = AsyncMock(return_value=result)
    store = PgVectorStore()

    with _patch_db(session):
        groups = await store.embed_model_groups(user_id="u1")

    assert groups == ["bge-m3"]
    sql = _sql_list(session)[0]
    assert "DISTINCT embed_model" in sql
    assert "metadata->>'embed_model'" not in sql
