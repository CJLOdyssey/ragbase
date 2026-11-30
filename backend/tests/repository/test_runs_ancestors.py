"""get_run_ancestors 沿 parent_run_id 链追溯到根节点。"""

import pytest


@pytest.mark.asyncio
async def test_get_run_ancestors_walks_chain(db_engine):
    from repository import create_run, get_run_ancestors

    r1 = await create_run("q1")
    r2 = await create_run("q2", parent_run_id=r1)
    r3 = await create_run("q3", parent_run_id=r2)
    chain = await get_run_ancestors(r3)
    assert [r.id for r in chain] == [r1, r2, r3]


@pytest.mark.asyncio
async def test_get_run_ancestors_unknown_returns_empty(db_engine):
    from repository import get_run_ancestors

    assert await get_run_ancestors("no-such-run") == []
