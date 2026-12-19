"""知识库仓库——多 KB 隔离的 CRUD。

用法::

    from repository.knowledge_bases import create_kb, change_indexing_config

    kb = await create_kb(user_id, "docs", embed_model="bge-m3")
    updated, affected = await change_indexing_config(kb.id, user_id, embed_model="bge-m3-v2")
"""

from typing import Any

from core.infra.database import KnowledgeBaseDB, KnowledgeItemDB, get_session_factory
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


async def count_knowledge_items_by_kb(user_id: str) -> dict[str, int]:
    """统计用户每个知识库中的资源数量。"""
    factory = get_session_factory()
    async with factory() as session:
        result = await session.execute(
            select(KnowledgeItemDB.knowledge_base_id, func.count(KnowledgeItemDB.id))
            .where(
                KnowledgeItemDB.user_id == user_id,
                KnowledgeItemDB.knowledge_base_id.isnot(None),
            )
            .group_by(KnowledgeItemDB.knowledge_base_id)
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
        # Nullify knowledge_items referencing this KB
        await session.execute(
            update(KnowledgeItemDB)
            .where(KnowledgeItemDB.knowledge_base_id == kb_id)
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


def _indexing_signature(config: dict[str, Any] | None) -> dict[str, Any]:
    """只保留会让已有向量过期的 parser_config 字段。

    文本/图片理解模型（text_model / image_model）与头像（avatar）只影响
    展示或后续解析，不应触发已索引资源的重建。
    title_index（向量化输入前置文档标题）与 image_index（OOXML 图片 OCR）
    都会改变入库文本或向量，因此必须保留在签名中；改动后重建已有向量。

    导入向导的四项解析参数（pdf_enhanced_parsing / processing_mode /
    chunk_condition / chunk_length_threshold）会改变解析与分块结果，因此
    保留在签名里。但旧知识库的 parser_config 里没有这些键——比较前先按
    默认值补齐，否则「第一次保存向导设置」会被误判成参数变更，
    把整库向量无谓地全部重建。
    """
    if not config:
        return {}
    normalized = dict(config)
    for key, default in (
        ("pdf_enhanced_parsing", False),
        ("processing_mode", "chunk"),
        ("chunk_condition", "length"),
        ("chunk_length_threshold", 1000),
    ):
        if normalized.get(key) is None:
            normalized[key] = default
    return {
        key: value
        for key, value in normalized.items()
        if key
        not in {
            "text_model",
            "image_model",
            "avatar",
        }
    }


async def change_indexing_config(
    kb_id: str,
    user_id: str,
    embed_model: str | None = None,
    parser_config: dict[str, Any] | None = None,
) -> tuple[KnowledgeBaseDB | None, list[str]]:
    """重新绑定 KB 的索引配置，并使受影响的已索引资源失效。

    向量是（嵌入模型、分块参数）的产物：改变任一项都会使现有向量过期，
    因此该 KB 的每个已索引资源都在同一事务中被重置为 ``indexed=False``——
    随后调用方清理过期分块并重新排队索引（后写胜出：在重建过程中再次
    重新绑定是安全的）。文本/图片理解模型只更新配置，不重置索引。

    仅更改提供的字段；两者原样传入时为空操作。
    返回 (updated_kb, affected_knowledge_item_ids)；未找到时返回 (None, [])。
    """
    factory = get_session_factory()
    async with factory() as session:
        kb = await _get_owned_kb(session, kb_id, user_id)
        if kb is None:
            return None, []

        affected: list[str] = []
        model_changed = embed_model is not None and kb.embed_model != embed_model
        existing_config = (
            dict(kb.parser_config) if isinstance(kb.parser_config, dict) else {}
        )
        merged_config = (
            {**existing_config, **parser_config}
            if parser_config is not None
            else existing_config
        )
        config_changed = parser_config is not None and merged_config != existing_config
        # 文本/图片理解模型只影响后续解析，不改变已有向量空间；只有分块参数
        # （以及未来新增的索引参数）变化才需要让已索引资源失效。
        indexing_changed = config_changed and _indexing_signature(
            existing_config
        ) != _indexing_signature(merged_config)
        if model_changed or indexing_changed:
            rows = await session.execute(
                select(KnowledgeItemDB.id).where(
                    KnowledgeItemDB.knowledge_base_id == kb_id,
                    KnowledgeItemDB.indexed.is_(True),
                )
            )
            affected = list(rows.scalars().all())
            if affected:
                await session.execute(
                    update(KnowledgeItemDB)
                    .where(KnowledgeItemDB.id.in_(affected))
                    .values(indexed=False, index_status="pending")
                )
            # 知识库级索引配置变更后统一采用新配置：清空条目级旧快照，
            # 避免详情展示、重建任务和失败重试三处读到不同参数。
            await session.execute(
                update(KnowledgeItemDB)
                .where(KnowledgeItemDB.knowledge_base_id == kb_id)
                .values(parse_config=None)
            )
            if model_changed:
                kb.embed_model = embed_model
        if config_changed:
            kb.parser_config = merged_config
        await session.commit()
        return kb, affected


async def change_embed_model(
    kb_id: str, user_id: str, embed_model: str
) -> tuple[KnowledgeBaseDB | None, list[str]]:
    """向后兼容垫片——只重新绑定嵌入模型。"""
    return await change_indexing_config(kb_id, user_id, embed_model=embed_model)


async def assign_knowledge_item_to_kb(knowledge_item_id: str, kb_id: str | None, user_id: str) -> bool:
    """将资源分配到 KB（kb_id 为 None 时置空）。

    找到并更新则返回 True，否则返回 False。
    校验资源与 KB（若提供）均属于 user_id。
    """
    factory = get_session_factory()
    async with factory() as session:
        # Verify knowledge_item ownership
        knowledge_item = await session.get(KnowledgeItemDB, knowledge_item_id)
        if knowledge_item is None or knowledge_item.user_id != user_id:
            return False
        # If assigning to a KB, verify KB ownership
        if kb_id is not None and not await _kb_belongs_to(session, kb_id, user_id):
            return False
        if knowledge_item.knowledge_base_id != kb_id:
            knowledge_item.parse_config = None
        knowledge_item.knowledge_base_id = kb_id
        await session.commit()
        return True


async def assign_knowledge_items_to_kb_batch(
    knowledge_item_ids: list[str], kb_id: str, user_id: str
) -> dict[str, Any]:
    """在单个事务中将多个资源分配到同一个 KB。

    逐项进行所有权校验（knowledge_item.user_id、KB.user_id）；不通过的项被跳过而非
    报错——调用方上报分配/跳过计数。
    返回 {"assigned": [knowledge_item_id...], "skipped": [knowledge_item_id...]}。
    """
    factory = get_session_factory()
    async with factory() as session:
        if not await _kb_belongs_to(session, kb_id, user_id):
            raise LookupError(f"knowledge base {kb_id} not found")

        rows = await session.execute(
            select(KnowledgeItemDB).where(KnowledgeItemDB.id.in_(knowledge_item_ids))
        )
        knowledge_items = {a.id: a for a in rows.scalars().all()}

        assigned: list[str] = []
        skipped: list[str] = []
        previous_kb_ids: dict[str, str | None] = {}
        for knowledge_item_id in knowledge_item_ids:
            knowledge_item = knowledge_items.get(knowledge_item_id)
            if knowledge_item is None or knowledge_item.user_id != user_id:
                skipped.append(knowledge_item_id)
                continue
            if knowledge_item.knowledge_base_id != kb_id:
                # 记录变更前的归属：路由层据此清旧向量/失效索引并重新入队。
                previous_kb_ids[knowledge_item_id] = knowledge_item.knowledge_base_id
                knowledge_item.parse_config = None
            knowledge_item.knowledge_base_id = kb_id
            assigned.append(knowledge_item_id)

        if assigned:
            await session.commit()
        return {
            "assigned": assigned,
            "skipped": skipped,
            "previous_kb_ids": previous_kb_ids,
        }
