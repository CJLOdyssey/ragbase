"""资源仓库——用户级资源库 CRUD。

用法::

    from repository.assets import create_asset, list_assets_by_user

    asset = await create_asset(user_id, "doc.pdf", "document", 1024, "/store/a1.pdf")
    assets = await list_assets_by_user(user_id, sort_by="updated_at", order="desc")
"""

from datetime import UTC, datetime
from typing import Any

from core.infra.database import AssetDB, get_session_factory
from sqlalchemy import Select, asc, desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession


async def _get_owned_asset(
    session: AsyncSession, asset_id: str, user_id: str
) -> AssetDB | None:
    """仅当资源行属于 user_id 时才获取。"""
    asset = await session.get(AssetDB, asset_id)
    if asset is None or asset.user_id != user_id:
        return None
    return asset


async def create_asset(
    user_id: str,
    name: str,
    asset_type: str,
    size_bytes: int,
    storage_path: str,
    source: str = "upload",
    source_ref: str | None = None,
    format: str | None = None,
) -> AssetDB:
    """创建并持久化资源行；返回创建的资源。"""
    asset = AssetDB(
        user_id=user_id,
        name=name,
        asset_type=asset_type,
        format=format,
        size_bytes=size_bytes,
        storage_path=storage_path,
        source=source,
        source_ref=source_ref,
    )
    factory = get_session_factory()
    async with factory() as session:
        session.add(asset)
        await session.commit()
    return asset


async def get_asset(asset_id: str) -> AssetDB | None:
    """按 ID 获取资源；不存在时返回 None。"""
    factory = get_session_factory()
    async with factory() as session:
        return await session.get(AssetDB, asset_id)


async def get_asset_for_user(asset_id: str, user_id: str) -> AssetDB | None:
    """仅当资源属于 user_id 时才获取，否则返回 None。"""
    factory = get_session_factory()
    async with factory() as session:
        return await _get_owned_asset(session, asset_id, user_id)


async def list_owned_asset_ids(
    user_id: str, asset_ids: list[str]
) -> list[str]:
    """一次查出给定编号中属于该用户的资源编号。"""
    if not asset_ids:
        return []
    factory = get_session_factory()
    async with factory() as session:
        result = await session.execute(
            select(AssetDB.id).where(
                AssetDB.user_id == user_id,
                AssetDB.id.in_(asset_ids),
            )
        )
        return list(result.scalars().all())


async def update_asset_name(asset_id: str, user_id: str, name: str) -> AssetDB | None:
    """仅当资源属于 user_id 时才重命名，否则返回 None。"""
    factory = get_session_factory()
    async with factory() as session:
        asset = await _get_owned_asset(session, asset_id, user_id)
        if asset is None:
            return None
        asset.name = name
        await session.commit()
        return asset


def _ordered_assets_stmt(
    user_id: str, sort_by: str | None, order: str | None
) -> Select[Any]:
    stmt = select(AssetDB).where(AssetDB.user_id == user_id)
    sort_map = {
        "usage_count": AssetDB.usage_count,
        "usage": AssetDB.usage_count,
        "updated_at": AssetDB.updated_at,
        "updated": AssetDB.updated_at,
        "last_used": AssetDB.updated_at,
        "lastUsed": AssetDB.updated_at,
        "name": AssetDB.name,
        "size": AssetDB.size_bytes,
        "created_at": AssetDB.created_at,
    }
    if sort_by in sort_map:
        col = sort_map[sort_by]
        direction = desc if (order or "desc").lower() == "desc" else asc
        return stmt.order_by(direction(col))
    return stmt.order_by(
        desc(AssetDB.updated_at), desc(AssetDB.usage_count), desc(AssetDB.created_at)
    )


async def list_assets_page_by_user(
    user_id: str,
    *,
    sort_by: str | None = None,
    order: str | None = None,
    page: int = 1,
    page_size: int = 50,
) -> tuple[list[AssetDB], int]:
    factory = get_session_factory()
    async with factory() as session:
        stmt = _ordered_assets_stmt(user_id, sort_by, order)
        total = await session.scalar(
            select(func.count()).select_from(AssetDB).where(AssetDB.user_id == user_id)
        )
        result = await session.execute(
            stmt.offset((page - 1) * page_size).limit(page_size)
        )
        return list(result.scalars().all()), int(total or 0)


async def list_assets_by_user(
    user_id: str,
    sort_by: str | None = None,
    order: str | None = None,
) -> list[AssetDB]:
    """列出用户的资源。

    默认排序：最近点击的在前，其次按点击次数降序
    （两者均降序——与前端保持一致）。显式指定 ``sort_by`` 时接受
    usage_count | updated_at | last_used | name | size | created_at。
    """
    factory = get_session_factory()
    async with factory() as session:
        stmt = _ordered_assets_stmt(user_id, sort_by, order)
        result = await session.execute(stmt)
        return list(result.scalars().all())


async def list_asset_ids_by_kb(kb_id: str, user_id: str) -> list[str]:
    """列出属于某知识库的资源 ID，限定所有者范围。"""
    factory = get_session_factory()
    async with factory() as session:
        result = await session.execute(
            select(AssetDB.id).where(
                AssetDB.knowledge_base_id == kb_id,
                AssetDB.user_id == user_id,
            )
        )
        return list(result.scalars().all())


async def delete_asset(asset_id: str) -> str | None:
    """删除资源行。找到则返回 storage_path，否则返回 None。"""
    factory = get_session_factory()
    async with factory() as session:
        asset = await session.get(AssetDB, asset_id)
        if asset is None:
            return None
        storage_path = asset.storage_path
        await session.delete(asset)
        await session.commit()
        return storage_path


async def increment_asset_usage(asset_id: str) -> None:
    """增加资源的 usage_count 并刷新最后点击时间（updated_at）。"""
    factory = get_session_factory()
    async with factory() as session:
        asset = await session.get(AssetDB, asset_id)
        if asset is not None:
            asset.usage_count += 1
            asset.updated_at = datetime.now(UTC)
            await session.commit()


async def set_asset_index_result(
    asset_id: str, indexed: bool, index_error: str | None
) -> None:
    """将索引终态持久化到资源行。

    成功：(True, None)——清除之前的失败记录。失败：(False, reason)——
    当 Redis 进度（10 分钟 TTL）过期后，UI 会读取此状态，因此失败的资源
    永远不会退化为“未索引”。
    """
    factory = get_session_factory()
    async with factory() as session:
        asset = await session.get(AssetDB, asset_id)
        if asset is not None:
            asset.indexed = indexed
            asset.index_error = index_error
            await session.commit()


async def update_asset_tags(
    asset_id: str, user_id: str, tags: list[str]
) -> AssetDB | None:
    """替换资源的人工精选标签（限定所有者）；返回更新后的资源。"""
    factory = get_session_factory()
    async with factory() as session:
        asset = await _get_owned_asset(session, asset_id, user_id)
        if asset is None:
            return None
        asset.tags = tags
        await session.commit()
        return asset
