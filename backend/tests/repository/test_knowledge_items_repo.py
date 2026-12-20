"""知识条目 repository 测试（单元，内存 sqlite）。"""

import pytest
from repository.knowledge_items import (
    create_knowledge_item,
    delete_knowledge_item,
    get_knowledge_item,
    get_knowledge_item_for_user,
    increment_knowledge_item_usage,
    list_knowledge_items_by_user,
    list_knowledge_items_page_by_user,
    set_knowledge_item_index_result,
    set_knowledge_item_parse_config,
    update_knowledge_item_name,
)

pytestmark = pytest.mark.unit


@pytest.mark.asyncio
async def test_knowledge_item_crud_roundtrip() -> None:
    knowledge_item = await create_knowledge_item("u1", "brand.md", "document", 42, "/tmp/knowledge-items/brand.md")
    assert knowledge_item.id
    assert knowledge_item.source == "upload"
    assert knowledge_item.source_ref is None
    fetched = await get_knowledge_item(knowledge_item.id)
    assert fetched is not None and fetched.name == "brand.md"
    assert [a.id for a in await list_knowledge_items_by_user("u1")] == [knowledge_item.id]
    await increment_knowledge_item_usage(knowledge_item.id)
    await set_knowledge_item_index_result(knowledge_item.id, True, None)
    updated = await get_knowledge_item(knowledge_item.id)
    assert updated is not None and updated.usage_count == 1 and updated.indexed is True
    path = await delete_knowledge_item(knowledge_item.id)
    assert path == "/tmp/knowledge-items/brand.md"
    assert await get_knowledge_item(knowledge_item.id) is None


@pytest.mark.asyncio
async def test_knowledge_item_page_returns_total_and_owner_scope() -> None:
    first = await create_knowledge_item("u1", "a.pdf", "document", 1, "/tmp/a.pdf")
    second = await create_knowledge_item("u1", "b.pdf", "document", 1, "/tmp/b.pdf")
    await create_knowledge_item("u2", "foreign.pdf", "document", 1, "/tmp/foreign.pdf")

    items, total = await list_knowledge_items_page_by_user(
        "u1", sort_by="name", order="asc", page=1, page_size=1
    )
    assert total == 2
    assert [item.id for item in items] == [first.id]
    items, total = await list_knowledge_items_page_by_user(
        "u1", sort_by="name", order="asc", page=2, page_size=1
    )
    assert total == 2
    assert [item.id for item in items] == [second.id]


@pytest.mark.asyncio
async def test_set_knowledge_item_index_result_persists_error() -> None:
    """失败会持久化原因；后续成功会清除它。"""
    knowledge_item = await create_knowledge_item("u1", "broken.pdf", "document", 10, "/tmp/x.pdf")
    await set_knowledge_item_index_result(knowledge_item.id, False, "startxref not found")
    failed = await get_knowledge_item(knowledge_item.id)
    assert failed is not None
    assert failed.indexed is False
    assert failed.index_error == "startxref not found"
    assert failed.index_status == "failed"

    await set_knowledge_item_index_result(
        knowledge_item.id, True, None, raw_text_length=321
    )
    ok = await get_knowledge_item(knowledge_item.id)
    assert ok is not None
    assert ok.indexed is True
    assert ok.index_status == "indexed"
    assert ok.index_error is None
    assert ok.raw_text_length == 321


@pytest.mark.asyncio
async def test_create_knowledge_item_with_url_source() -> None:
    knowledge_item = await create_knowledge_item(
        "u1",
        "remote.md",
        "document",
        42,
        "/tmp/knowledge-items/remote.md",
        source="url",
        source_ref="https://example.com/doc.md",
    )
    assert knowledge_item.source == "url"
    assert knowledge_item.source_ref == "https://example.com/doc.md"
    fetched = await get_knowledge_item(knowledge_item.id)
    assert fetched is not None and fetched.source == "url"
    assert fetched.source_ref == "https://example.com/doc.md"


@pytest.mark.asyncio
async def test_get_knowledge_item_for_user_scoped() -> None:
    knowledge_item = await create_knowledge_item("u1", "brand.md", "document", 42, "/tmp/knowledge-items/brand.md")
    assert await get_knowledge_item_for_user(knowledge_item.id, "u1") is not None
    assert await get_knowledge_item_for_user(knowledge_item.id, "u2") is None
    assert await get_knowledge_item_for_user("no-such-knowledge_item", "u1") is None


@pytest.mark.asyncio
async def test_update_knowledge_item_name_owner_only() -> None:
    knowledge_item = await create_knowledge_item("u1", "old.md", "document", 42, "/tmp/knowledge-items/old.md")

    renamed = await update_knowledge_item_name(knowledge_item.id, "u1", "new.md")
    assert renamed is not None and renamed.name == "new.md"

    assert await update_knowledge_item_name(knowledge_item.id, "u2", "hijack.md") is None
    assert await update_knowledge_item_name("no-such-knowledge_item", "u1", "x.md") is None

    fetched = await get_knowledge_item(knowledge_item.id)
    assert fetched is not None and fetched.name == "new.md"


@pytest.mark.asyncio
async def test_set_knowledge_item_parse_config_owner_only() -> None:
    knowledge_item = await create_knowledge_item("u1", "doc.pdf", "document", 1, "/tmp/doc.pdf")
    assert knowledge_item.parse_config is None

    saved = await set_knowledge_item_parse_config(knowledge_item.id, "u1", {"chunk_size": 300})
    assert saved is not None and saved.parse_config == {"chunk_size": 300}
    fetched = await get_knowledge_item(knowledge_item.id)
    assert fetched is not None and fetched.parse_config == {"chunk_size": 300}

    # 非所有者不能改；清空回落到知识库默认值
    assert await set_knowledge_item_parse_config(knowledge_item.id, "u2", {"chunk_size": 1}) is None
    cleared = await set_knowledge_item_parse_config(knowledge_item.id, "u1", None)
    assert cleared is not None and cleared.parse_config is None


@pytest.mark.asyncio
async def test_index_retry_backoff_and_prepare_restore_roundtrip() -> None:
    """失败累计退避、成功清零；入队前准备清空状态且可原样回滚。"""
    from repository.knowledge_items import (
        get_knowledge_item,
        prepare_knowledge_item_index_retry,
        restore_knowledge_item_index_retry,
    )

    item = await create_knowledge_item("u1", "retry.pdf", "document", 10, "/tmp/retry.pdf")
    await set_knowledge_item_index_result(item.id, False, "first failure")
    first = await get_knowledge_item(item.id)
    assert first is not None and first.index_retry_count == 1
    assert first.index_next_retry_at is not None

    await set_knowledge_item_index_result(item.id, False, "second failure")
    second = await get_knowledge_item(item.id)
    assert second is not None and second.index_retry_count == 2
    assert second.index_next_retry_at > first.index_next_retry_at

    snapshot = await prepare_knowledge_item_index_retry(item.id)
    assert snapshot is not None
    prepared = await get_knowledge_item(item.id)
    assert prepared is not None
    assert prepared.indexed is False
    assert prepared.index_status == "queued"
    assert prepared.index_error is None
    assert prepared.index_retry_count == 0
    assert prepared.index_next_retry_at is None

    await restore_knowledge_item_index_retry(item.id, snapshot)
    restored = await get_knowledge_item(item.id)
    assert restored is not None
    assert restored.index_status == "failed"
    assert restored.index_error == "second failure"
    assert restored.index_retry_count == 2
    assert restored.index_next_retry_at == second.index_next_retry_at

    await set_knowledge_item_index_result(item.id, True, None)
    done = await get_knowledge_item(item.id)
    assert done is not None
    assert done.index_retry_count == 0
    assert done.index_next_retry_at is None
