"""知识库仓库——多 KB 隔离的 CRUD。

用法::

    from repository.knowledge_bases import create_kb, change_indexing_config

    kb = await create_kb(user_id, "docs", embed_model="bge-m3")
    updated, affected = await change_indexing_config(kb.id, user_id, embed_model="bge-m3-v2")
"""

from typing import Any

from core.infra.database import AssetDB, KnowledgeBaseDB, get_session_factory
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession


async def _get_owned_kb(
    session: AsyncSession, kb_id: str, user_id: str
) -> KnowledgeBaseDB | None:
    """仅当 KB 行属于 user_id 时才获取。"""
    result = await session.execute(
        select(KnowledgeBaseDB).where(
            KnowledgeBaseDB.id == kb_id,
            KnowledgeBaseDB.user_id == user_id,
        )
    )
    return result.scalar_one_or_none()


async def _kb_belongs_to(session: AsyncSession, kb_id: str, user_id: str) -> bool:
    """当该 id 的 KB 存在且属于 user_id 时返回 True。"""
    result = await session.execute(
        select(KnowledgeBaseDB.id).where(
            KnowledgeBaseDB.id == kb_id,
            KnowledgeBaseDB.user_id == user_id,
        )
    )
    return result.scalar_one_or_none() is not None


async def create_kb(
    user_id: str,
    name: str,
    description: str = "",
    embed_model: str | None = None,
    parser_config: dict[str, Any] | None = None,
) -> KnowledgeBaseDB:
    """创建并持久化知识库行；返回创建的 KB。"""
    kb = KnowledgeBaseDB(
        user_id=user_id,
        name=name,
        description=description,
        embed_model=embed_model,
        parser_config=parser_config,
    )
    factory = get_session_factory()
    async with factory() as session:
        session.add(kb)
        await session.commit()
    return kb


async def list_kbs(user_id: str) -> list[KnowledgeBaseDB]:
    """列出用户的知识库，最新的在前。"""
    factory = get_session_factory()
    async with factory() as session:
        result = await session.execute(
            select(KnowledgeBaseDB)
            .where(KnowledgeBaseDB.user_id == user_id)
            .order_by(KnowledgeBaseDB.created_at.desc())
        )
        return list(result.scalars().all())


async def count_assets_by_kb(user_id: str) -> dict[str, int]:
    """统计用户每个知识库中的资源数量。"""
    factory = get_session_factory()
    async with factory() as session:
        result = await session.execute(
            select(AssetDB.knowledge_base_id, func.count(AssetDB.id))
            .where(
                AssetDB.user_id == user_id,
                AssetDB.knowledge_base_id.isnot(None),
            )
            .group_by(AssetDB.knowledge_base_id)
        )
        return {kb_id: count for kb_id, count in result.all() if kb_id}


async def get_kb(kb_id: str, user_id: str) -> KnowledgeBaseDB | None:
    """仅当 KB 属于 user_id 时才获取，否则返回 None。"""
    factory = get_session_factory()
    async with factory() as session:
        return await _get_owned_kb(session, kb_id, user_id)


async def delete_kb(kb_id: str, user_id: str) -> bool:
    """删除 KB，并将所有引用它的资源的 knowledge_base_id 置空。

    找到并删除则返回 True，否则返回 False。
    """
    factory = get_session_factory()
    async with factory() as session:
        kb = await _get_owned_kb(session, kb_id, user_id)
        if kb is None:
            return False
        # Nullify assets referencing this KB
        await session.execute(
            update(AssetDB)
            .where(AssetDB.knowledge_base_id == kb_id)
            .values(knowledge_base_id=None)
        )
        await session.delete(kb)
        await session.commit()
        return True


async def update_kb(
    kb_id: str, user_id: str, name: str | None = None, description: str | None = None
) -> KnowledgeBaseDB | None:
    """更新 KB 的名称/描述。返回更新后的 KB；未找到返回 None。"""
    factory = get_session_factory()
    async with factory() as session:
        kb = await _get_owned_kb(session, kb_id, user_id)
        if kb is None:
            return None
        if name is not None:
            kb.name = name
        if description is not None:
            kb.description = description
        await session.commit()
        return kb


async def change_indexing_config(
    kb_id: str,
    user_id: str,
    embed_model: str | None = None,
    parser_config: dict[str, Any] | None = None,
) -> tuple[KnowledgeBaseDB | None, list[str]]:
    """重新绑定 KB 的索引配置，并使其已索引资源失效。

    向量是（嵌入模型、分块参数）的产物：改变任一项都会使现有向量过期，
    因此该 KB 的每个已索引资源都在同一事务中被重置为 ``indexed=False``——
    随后调用方清理过期分块并重新排队索引（后写胜出：在重建过程中再次
    重新绑定是安全的）。

    仅更改提供的字段；两者原样传入时为空操作。
    返回 (updated_kb, affected_asset_ids)；未找到时返回 (None, [])。
    """
    factory = get_session_factory()
    async with factory() as session:
        kb = await _get_owned_kb(session, kb_id, user_id)
        if kb is None:
            return None, []

        affected: list[str] = []
        model_changed = embed_model is not None and kb.embed_model != embed_model
        config_changed = (
            parser_config is not None and kb.parser_config != parser_config
        )
        if model_changed or config_changed:
            rows = await session.execute(
                select(AssetDB.id).where(
                    AssetDB.knowledge_base_id == kb_id,
                    AssetDB.indexed.is_(True),
                )
            )
            affected = list(rows.scalars().all())
            if affected:
                await session.execute(
                    update(AssetDB)
                    .where(AssetDB.id.in_(affected))
                    .values(indexed=False)
                )
            if model_changed:
                kb.embed_model = embed_model
            if config_changed:
                kb.parser_config = parser_config
        await session.commit()
        return kb, affected


async def change_embed_model(
    kb_id: str, user_id: str, embed_model: str
) -> tuple[KnowledgeBaseDB | None, list[str]]:
    """向后兼容垫片——只重新绑定嵌入模型。"""
    return await change_indexing_config(kb_id, user_id, embed_model=embed_model)


async def assign_asset_to_kb(asset_id: str, kb_id: str | None, user_id: str) -> bool:
    """将资源分配到 KB（kb_id 为 None 时置空）。

    找到并更新则返回 True，否则返回 False。
    校验资源与 KB（若提供）均属于 user_id。
    """
    factory = get_session_factory()
    async with factory() as session:
        # Verify asset ownership
        asset = await session.get(AssetDB, asset_id)
        if asset is None or asset.user_id != user_id:
            return False
        # If assigning to a KB, verify KB ownership
        if kb_id is not None and not await _kb_belongs_to(session, kb_id, user_id):
            return False
        asset.knowledge_base_id = kb_id
        await session.commit()
        return True


async def assign_assets_to_kb_batch(
    asset_ids: list[str], kb_id: str, user_id: str
) -> dict[str, Any]:
    """在单个事务中将多个资源分配到同一个 KB。

    逐项进行所有权校验（asset.user_id、KB.user_id）；不通过的项被跳过而非
    报错——调用方上报分配/跳过计数。
    返回 {"assigned": [asset_id...], "skipped": [asset_id...]}。
    """
    factory = get_session_factory()
    async with factory() as session:
        if not await _kb_belongs_to(session, kb_id, user_id):
            raise LookupError(f"knowledge base {kb_id} not found")

        rows = await session.execute(
            select(AssetDB).where(AssetDB.id.in_(asset_ids))
        )
        assets = {a.id: a for a in rows.scalars().all()}

        assigned: list[str] = []
        skipped: list[str] = []
        for asset_id in asset_ids:
            asset = assets.get(asset_id)
            if asset is None or asset.user_id != user_id:
                skipped.append(asset_id)
                continue
            asset.knowledge_base_id = kb_id
            assigned.append(asset_id)

        if assigned:
            await session.commit()
        return {"assigned": assigned, "skipped": skipped}
