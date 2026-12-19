"""资源仓库——用户级资源库 CRUD。

用法::

    from repository.knowledge_items import create_knowledge_item, list_knowledge_items_by_user

    knowledge_item = await create_knowledge_item(user_id, "doc.pdf", "document", 1024, "/store/a1.pdf")
    knowledge_items = await list_knowledge_items_by_user(user_id, sort_by="updated_at", order="desc")
"""

import os
from datetime import UTC, datetime, timedelta
from typing import Any

from core.infra.database import get_session_factory
from orm import KnowledgeItemDB
from sqlalchemy import Select, asc, desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

INDEX_STATUS_PENDING = "pending"
INDEX_STATUS_QUEUED = "queued"
INDEX_STATUS_PROCESSING = "processing"
INDEX_STATUS_INDEXED = "indexed"
INDEX_STATUS_FAILED = "failed"
INDEX_STATUS_ACTIVE = frozenset({INDEX_STATUS_QUEUED, INDEX_STATUS_PROCESSING})

INDEX_SWEEP_MAX_ATTEMPTS = max(1, int(os.environ.get("INDEX_SWEEP_MAX_ATTEMPTS", "8")))
INDEX_SWEEP_BACKOFF_BASE_SECONDS = max(
    1.0, float(os.environ.get("INDEX_SWEEP_BACKOFF_BASE_SECONDS", "300"))
)
INDEX_SWEEP_BACKOFF_MAX_SECONDS = max(
    INDEX_SWEEP_BACKOFF_BASE_SECONDS,
    float(os.environ.get("INDEX_SWEEP_BACKOFF_MAX_SECONDS", "3600")),
)


def _index_retry_delay_seconds(attempt: int) -> float:
    """自动重试退避：base * 2^(attempt-1)，封顶 max。"""
    exponent = max(0, attempt - 1)
    delay: float = min(
        INDEX_SWEEP_BACKOFF_BASE_SECONDS * (2**exponent), INDEX_SWEEP_BACKOFF_MAX_SECONDS
    )
    return delay


async def _get_owned_knowledge_item(
    session: AsyncSession, knowledge_item_id: str, user_id: str
) -> KnowledgeItemDB | None:
    """仅当资源行属于 user_id 时才获取。"""
    knowledge_item = await session.get(KnowledgeItemDB, knowledge_item_id)
    if knowledge_item is None or knowledge_item.user_id != user_id:
        return None
    return knowledge_item


async def create_knowledge_item(
    user_id: str,
    name: str,
    knowledge_item_type: str,
    size_bytes: int,
    storage_path: str,
    source: str = "upload",
    source_ref: str | None = None,
    format: str | None = None,
    knowledge_base_id: str | None = None,
    *,
    external_id: str | None = None,
    chunk_origin: str = "parsed",
    tags: list[str] | None = None,
    parse_config: dict[str, Any] | None = None,
    raw_text_length: int | None = None,
) -> KnowledgeItemDB:
    """创建并持久化资源行；返回创建的资源。

    knowledge_base_id 可选：上传/URL 导入可在同一请求内完成归属，
    避免「先建条目、再单独 assign」两步非原子导致条目遗落为未分类。
    """
    knowledge_item = KnowledgeItemDB(
        user_id=user_id,
        name=name,
        knowledge_item_type=knowledge_item_type,
        format=format,
        size_bytes=size_bytes,
        storage_path=storage_path,
        source=source,
        source_ref=source_ref,
        knowledge_base_id=knowledge_base_id,
        external_id=external_id,
        chunk_origin=chunk_origin,
        tags=tags or [],
        parse_config=parse_config,
        raw_text_length=raw_text_length,
        index_status=INDEX_STATUS_PENDING,
    )
    factory = get_session_factory()
    async with factory() as session:
        session.add(knowledge_item)
        await session.commit()
    return knowledge_item


async def update_knowledge_item_for_import(
    knowledge_item_id: str,
    user_id: str,
    *,
    name: str,
    format: str | None,
    size_bytes: int,
    storage_path: str,
    source: str,
    external_id: str | None,
    chunk_origin: str,
    tags: list[str],
    parse_config: dict[str, Any] | None,
    raw_text_length: int | None = None,
) -> KnowledgeItemDB | None:
    """覆盖导入时更新条目元数据并重置索引终态（保留 id / 归属知识库）。"""
    factory = get_session_factory()
    async with factory() as session:
        item = await _get_owned_knowledge_item(session, knowledge_item_id, user_id)
        if item is None:
            return None
        item.name = name
        item.format = format
        item.size_bytes = size_bytes
        item.storage_path = storage_path
        item.source = source
        item.external_id = external_id
        item.chunk_origin = chunk_origin
        item.tags = tags
        item.parse_config = parse_config
        if raw_text_length is not None:
            item.raw_text_length = raw_text_length
        item.indexed = False
        item.index_status = INDEX_STATUS_PENDING
        item.index_error = None
        item.index_retry_count = 0
        item.index_next_retry_at = None
        await session.commit()
        return item


async def get_knowledge_item(knowledge_item_id: str) -> KnowledgeItemDB | None:
    """按 ID 获取资源；不存在时返回 None。"""
    factory = get_session_factory()
    async with factory() as session:
        return await session.get(KnowledgeItemDB, knowledge_item_id)


async def get_knowledge_item_for_user(knowledge_item_id: str, user_id: str) -> KnowledgeItemDB | None:
    """仅当资源属于 user_id 时才获取，否则返回 None。"""
    factory = get_session_factory()
    async with factory() as session:
        return await _get_owned_knowledge_item(session, knowledge_item_id, user_id)


async def list_owned_knowledge_item_ids(
    user_id: str, knowledge_item_ids: list[str]
) -> list[str]:
    """一次查出给定编号中属于该用户的资源编号。"""
    if not knowledge_item_ids:
        return []
    factory = get_session_factory()
    async with factory() as session:
        result = await session.execute(
            select(KnowledgeItemDB.id).where(
                KnowledgeItemDB.user_id == user_id,
                KnowledgeItemDB.id.in_(knowledge_item_ids),
            )
        )
        return list(result.scalars().all())


async def update_knowledge_item_name(knowledge_item_id: str, user_id: str, name: str) -> KnowledgeItemDB | None:
    """仅当资源属于 user_id 时才重命名，否则返回 None。"""
    factory = get_session_factory()
    async with factory() as session:
        knowledge_item = await _get_owned_knowledge_item(session, knowledge_item_id, user_id)
        if knowledge_item is None:
            return None
        knowledge_item.name = name
        await session.commit()
        return knowledge_item


def _ordered_knowledge_items_stmt(
    user_id: str,
    sort_by: str | None,
    order: str | None,
    knowledge_base_id: str | None = None,
) -> Select[KnowledgeItemDB]:
    stmt = select(KnowledgeItemDB).where(KnowledgeItemDB.user_id == user_id)
    if knowledge_base_id is not None:
        stmt = stmt.where(KnowledgeItemDB.knowledge_base_id == knowledge_base_id)
    sort_map = {
        "usage_count": KnowledgeItemDB.usage_count,
        "usage": KnowledgeItemDB.usage_count,
        "updated_at": KnowledgeItemDB.updated_at,
        "updated": KnowledgeItemDB.updated_at,
        "last_used": KnowledgeItemDB.updated_at,
        "lastUsed": KnowledgeItemDB.updated_at,
        "name": KnowledgeItemDB.name,
        "size": KnowledgeItemDB.size_bytes,
        "created_at": KnowledgeItemDB.created_at,
    }
    if sort_by in sort_map:
        col = sort_map[sort_by]
        direction = desc if (order or "desc").lower() == "desc" else asc
        return stmt.order_by(direction(col))
    return stmt.order_by(
        desc(KnowledgeItemDB.updated_at), desc(KnowledgeItemDB.usage_count), desc(KnowledgeItemDB.created_at)
    )


async def list_knowledge_items_page_by_user(
    user_id: str,
    *,
    sort_by: str | None = None,
    order: str | None = None,
    page: int = 1,
    page_size: int = 50,
    knowledge_base_id: str | None = None,
) -> tuple[list[KnowledgeItemDB], int]:
    factory = get_session_factory()
    async with factory() as session:
        stmt = _ordered_knowledge_items_stmt(user_id, sort_by, order, knowledge_base_id)
        count_stmt = select(func.count()).select_from(KnowledgeItemDB).where(
            KnowledgeItemDB.user_id == user_id
        )
        if knowledge_base_id is not None:
            count_stmt = count_stmt.where(
                KnowledgeItemDB.knowledge_base_id == knowledge_base_id
            )
        total = await session.scalar(count_stmt)
        result = await session.execute(
            stmt.offset((page - 1) * page_size).limit(page_size)
        )
        return list(result.scalars().all()), int(total or 0)


async def list_knowledge_items_by_user(
    user_id: str,
    sort_by: str | None = None,
    order: str | None = None,
) -> list[KnowledgeItemDB]:
    """列出用户的资源。

    默认排序：最近点击的在前，其次按点击次数降序
    （两者均降序——与前端保持一致）。显式指定 ``sort_by`` 时接受
    usage_count | updated_at | last_used | name | size | created_at。
    """
    factory = get_session_factory()
    async with factory() as session:
        stmt = _ordered_knowledge_items_stmt(user_id, sort_by, order)
        result = await session.execute(stmt)
        return list(result.scalars().all())


async def list_knowledge_item_ids_by_kb(kb_id: str, user_id: str) -> list[str]:
    """列出属于某知识库的资源 ID，限定所有者范围。"""
    factory = get_session_factory()
    async with factory() as session:
        result = await session.execute(
            select(KnowledgeItemDB.id).where(
                KnowledgeItemDB.knowledge_base_id == kb_id,
                KnowledgeItemDB.user_id == user_id,
            )
        )
        return list(result.scalars().all())


async def delete_knowledge_item(knowledge_item_id: str) -> str | None:
    """删除资源行。找到则返回 storage_path，否则返回 None。"""
    factory = get_session_factory()
    async with factory() as session:
        knowledge_item = await session.get(KnowledgeItemDB, knowledge_item_id)
        if knowledge_item is None:
            return None
        storage_path = knowledge_item.storage_path
        await session.delete(knowledge_item)
        await session.commit()
        return storage_path


async def increment_knowledge_item_usage(knowledge_item_id: str) -> None:
    """增加资源的 usage_count 并刷新最后点击时间（updated_at）。"""
    factory = get_session_factory()
    async with factory() as session:
        knowledge_item = await session.get(KnowledgeItemDB, knowledge_item_id)
        if knowledge_item is not None:
            knowledge_item.usage_count += 1
            knowledge_item.updated_at = datetime.now(UTC)
            await session.commit()


async def set_knowledge_item_index_result(
    knowledge_item_id: str,
    indexed: bool,
    index_error: str | None,
    *,
    raw_text_length: int | None = None,
) -> None:
    """将索引终态持久化到资源行。

    成功：(True, None)——清除之前的失败记录。失败：(False, reason)——
    当 Redis 进度（10 分钟 TTL）过期后，UI 会读取此状态，因此失败的资源
    永远不会退化为“未索引”。
    """
    factory = get_session_factory()
    async with factory() as session:
        knowledge_item = await session.get(KnowledgeItemDB, knowledge_item_id)
        if knowledge_item is not None:
            knowledge_item.indexed = indexed
            knowledge_item.index_error = index_error
            if indexed:
                knowledge_item.index_status = INDEX_STATUS_INDEXED
            elif index_error is not None:
                knowledge_item.index_status = INDEX_STATUS_FAILED
            else:
                knowledge_item.index_status = INDEX_STATUS_PENDING
            if indexed:
                # 成功即清零失败计数，后续文件变更重建按首次失败重新退避。
                knowledge_item.index_retry_count = 0
                knowledge_item.index_next_retry_at = None
                if raw_text_length is not None:
                    knowledge_item.raw_text_length = max(0, int(raw_text_length))
            elif index_error is not None:
                count = int(knowledge_item.index_retry_count or 0) + 1
                knowledge_item.index_retry_count = count
                knowledge_item.index_next_retry_at = datetime.now(UTC) + timedelta(
                    seconds=_index_retry_delay_seconds(count)
                )
            await session.commit()


async def reset_knowledge_item_index_retry(knowledge_item_id: str) -> None:
    """手动触发索引/重试时清零失败计数与退避，让自动扫描重新从第一次开始。"""
    factory = get_session_factory()
    async with factory() as session:
        knowledge_item = await session.get(KnowledgeItemDB, knowledge_item_id)
        if knowledge_item is not None:
            knowledge_item.index_retry_count = 0
            knowledge_item.index_next_retry_at = None
            await session.commit()


async def prepare_knowledge_item_index_retry(
    knowledge_item_id: str,
) -> dict[str, Any] | None:
    """入队前清空旧错误与退避状态，返回快照供入队失败时原样回滚。"""
    factory = get_session_factory()
    async with factory() as session:
        knowledge_item = await session.get(KnowledgeItemDB, knowledge_item_id)
        if knowledge_item is None:
            return None
        snapshot: dict[str, Any] = {
            "indexed": bool(knowledge_item.indexed),
            "index_status": getattr(knowledge_item, "index_status", None),
            "index_error": knowledge_item.index_error,
            "index_retry_count": int(knowledge_item.index_retry_count or 0),
            "index_next_retry_at": knowledge_item.index_next_retry_at,
        }
        # 重建/重训也视为一次新的索引入队：清除历史失败并离开 indexed 终态，
        # 否则已索引条目重建期间仍会被判定为“已完成”，前端不会展示处理中进度。
        knowledge_item.indexed = False
        knowledge_item.index_status = INDEX_STATUS_QUEUED
        knowledge_item.index_error = None
        knowledge_item.index_retry_count = 0
        knowledge_item.index_next_retry_at = None
        await session.commit()
        return snapshot


async def restore_knowledge_item_index_retry(
    knowledge_item_id: str, snapshot: dict[str, Any]
) -> None:
    """入队失败时恢复入队前的错误与退避状态，不产生额外失败计数。"""
    factory = get_session_factory()
    async with factory() as session:
        knowledge_item = await session.get(KnowledgeItemDB, knowledge_item_id)
        if knowledge_item is not None:
            restored_indexed = bool(snapshot.get("indexed", False))
            knowledge_item.indexed = restored_indexed
            restored_status = snapshot.get("index_status")
            if restored_status not in {
                INDEX_STATUS_PENDING,
                INDEX_STATUS_QUEUED,
                INDEX_STATUS_PROCESSING,
                INDEX_STATUS_INDEXED,
                INDEX_STATUS_FAILED,
            }:
                if restored_indexed:
                    restored_status = INDEX_STATUS_INDEXED
                elif snapshot.get("index_error") is not None:
                    restored_status = INDEX_STATUS_FAILED
                else:
                    restored_status = INDEX_STATUS_PENDING
            knowledge_item.index_status = restored_status
            knowledge_item.index_error = snapshot.get("index_error")
            knowledge_item.index_retry_count = int(snapshot.get("index_retry_count") or 0)
            knowledge_item.index_next_retry_at = snapshot.get("index_next_retry_at")
            await session.commit()


async def update_knowledge_item_tags(
    knowledge_item_id: str, user_id: str, tags: list[str]
) -> KnowledgeItemDB | None:
    """替换资源的人工精选标签（限定所有者）；返回更新后的资源。"""
    factory = get_session_factory()
    async with factory() as session:
        knowledge_item = await _get_owned_knowledge_item(session, knowledge_item_id, user_id)
        if knowledge_item is None:
            return None
        knowledge_item.tags = tags
        await session.commit()
        return knowledge_item


async def set_knowledge_item_parse_config(
    knowledge_item_id: str, user_id: str, parse_config: dict[str, Any] | None
) -> KnowledgeItemDB | None:
    """保存该条目的解析参数快照（限定所有者）；None 表示清空回知识库默认值。"""
    factory = get_session_factory()
    async with factory() as session:
        knowledge_item = await _get_owned_knowledge_item(session, knowledge_item_id, user_id)
        if knowledge_item is None:
            return None
        knowledge_item.parse_config = parse_config
        await session.commit()
        return knowledge_item
