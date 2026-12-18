"""PgVectorStore 的分块治理操作（编辑/禁用/删除/新增）。

从 rag_store.py 拆出以遵守 400 行文件预算；混入 PgVectorStore，使调用方
仍只面对单一入口对象。
"""

import hashlib
import json
from typing import TYPE_CHECKING, Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from rag.rag_vector_type import PG_TYPE

if TYPE_CHECKING:
    from typing import Protocol

    class _Host(Protocol):
        """存储宿主的结构化视图（避免循环类型导入）。"""

        async def _ensure_table(self) -> None: ...
else:
    _Host = object


def _vector_literal(embedding: list[float]) -> str:
    """将向量格式化为 CAST(... AS halfvec) 使用的 pgvector 数组字面量。"""
    return "[" + ",".join(str(v) for v in embedding) + "]"


def _hash_chunk_id(chunk_text: str, salt: str | None = None) -> str:
    """为人工精选分块生成确定性的内容哈希 id（按文本去重）。"""
    raw = chunk_text if salt is None else f"{salt}:{chunk_text}"
    return hashlib.sha256(raw.encode()).hexdigest()[:16]


class CurationMixin(_Host):
    """人工分块 CRUD：每个操作都经过所有者校验并感知嵌入。

    宿主基类在 TYPE_CHECKING 下是真实类型（使 mypy 能看到 _ensure_table），
    运行时则是普通 ``object``——标准的 mixin 模式。
    """

    async def _chunk_owner_ok(
        self, session: AsyncSession, chunk_id: str, knowledge_item_id: str, user_id: str
    ) -> bool:
        """所有权校验：分块必须属于调用方的资源。"""
        row = await session.execute(
            text(
                "SELECT 1 FROM vector_chunks "
                "WHERE id = :cid AND knowledge_item_id = :aid AND user_id = :uid"
            ),
            {"cid": chunk_id, "aid": knowledge_item_id, "uid": user_id},
        )
        return row.scalar() is not None

    async def update_chunk_text(
        self,
        chunk_id: str,
        knowledge_item_id: str,
        user_id: str,
        chunk_text: str,
        embedding: list[float],
        embed_model: str | None,
    ) -> str | None:
        """就地改写分块文本并重新嵌入（人工精选）。

        返回新的（内容哈希）分块 id；未找到时返回 None。

        嵌入必须由 KB 当前绑定的模型产生，以保证分块留在其组内；embed_model
        会记录在 metadata 中。新 id 以资源 id 加盐——与 ``add_manual_chunk``
        相同的方案——因此编辑操作永远不会与消息分块（不加盐）或另一资源中
        文本相同的分块发生冲突。
        """
        await self._ensure_table()
        from core.infra.database import get_session_factory

        factory = get_session_factory()
        async with factory() as session:
            if not await self._chunk_owner_ok(session, chunk_id, knowledge_item_id, user_id):
                return None
            emb_str = _vector_literal(embedding)
            # Content-hash id keeps re-edits idempotent per text.
            new_id = _hash_chunk_id(chunk_text, knowledge_item_id)
            if new_id != chunk_id:
                # 改成与同条目另一分块相同的文本会生成相同 id：直接合并到目标分块
                # （更新其向量/文本、保留其启停状态），再删除旧分块，避免主键冲突 500。
                target_exists = (
                    await session.execute(
                        text(
                            "SELECT 1 FROM vector_chunks "
                            "WHERE id = :nid AND knowledge_item_id = :aid AND user_id = :uid"
                        ),
                        {"nid": new_id, "aid": knowledge_item_id, "uid": user_id},
                    )
                ).scalar()
                if target_exists is not None:
                    await session.execute(
                        text(
                            f"""
                            UPDATE vector_chunks
                            SET text = :txt,
                                embedding = CAST(:emb AS {PG_TYPE}),
                                embed_model = :em,
                                metadata = (
                                    jsonb_set(
                                        COALESCE(metadata, '{{}}'::jsonb),
                                        '{{embed_model}}',
                                        to_jsonb(:em::text)
                                    )
                                    - 'original_text'
                                    - 'context_prefix'
                                )
                            WHERE id = :nid
                              AND knowledge_item_id = :aid
                              AND user_id = :uid
                            """
                        ),
                        {
                            "txt": chunk_text,
                            "emb": emb_str,
                            "nid": new_id,
                            "aid": knowledge_item_id,
                            "uid": user_id,
                            "em": embed_model,
                        },
                    )
                    await session.execute(
                        text(
                            "DELETE FROM vector_chunks "
                            "WHERE id = :cid AND knowledge_item_id = :aid AND user_id = :uid"
                        ),
                        {
                            "cid": chunk_id,
                            "aid": knowledge_item_id,
                            "uid": user_id,
                        },
                    )
                    await session.commit()
                    return new_id
            await session.execute(
                text(
                    f"""
                    UPDATE vector_chunks
                    SET text = :txt,
                        embedding = CAST(:emb AS {PG_TYPE}),
                        id = :new_id,
                        embed_model = :em,
                        metadata = (
                            jsonb_set(
                                COALESCE(metadata, '{{}}'::jsonb),
                                '{{embed_model}}',
                                to_jsonb(:em::text)
                            )
                            - 'original_text'
                            - 'context_prefix'
                        )
                    WHERE id = :cid AND knowledge_item_id = :aid AND user_id = :uid
                    """
                ),
                {
                    "txt": chunk_text,
                    "emb": emb_str,
                    "new_id": new_id,
                    "cid": chunk_id,
                    "aid": knowledge_item_id,
                    "uid": user_id,
                    "em": embed_model,
                },
            )
            await session.commit()
            return new_id

    async def sync_chunks_tags(
        self,
        knowledge_item_id: str,
        user_id: str,
        old_tags: list[str],
        new_tags: list[str],
    ) -> None:
        """把条目维度的用户标签同步到已有分块（保留文档自动提取标签）。"""
        await self._ensure_table()
        from core.infra.database import get_session_factory

        factory = get_session_factory()
        async with factory() as session:
            await session.execute(
                text(
                    """
                    UPDATE vector_chunks
                    SET tags = COALESCE(
                        (SELECT array_agg(DISTINCT tag ORDER BY tag)
                         FROM unnest(COALESCE(tags, ARRAY[]::text[]) || CAST(:new_tags AS text[])) AS tag
                         WHERE tag <> ALL(CAST(:old_tags AS text[]))),
                        ARRAY[]::text[]
                    )
                    WHERE knowledge_item_id = :aid AND user_id = :uid
                    """
                ),
                {
                    "aid": knowledge_item_id,
                    "uid": user_id,
                    "old_tags": old_tags,
                    "new_tags": new_tags,
                },
            )
            await session.commit()

    async def sync_knowledge_item_name(
        self, knowledge_item_id: str, user_id: str, new_name: str
    ) -> None:
        """重命名条目后同步分块元数据中的引用来源名。"""
        await self._ensure_table()
        from core.infra.database import get_session_factory

        factory = get_session_factory()
        async with factory() as session:
            await session.execute(
                text(
                    """
                    UPDATE vector_chunks
                    SET metadata = jsonb_set(
                        COALESCE(metadata, '{}'::jsonb),
                        '{knowledge_item_name}',
                        to_jsonb(:name::text)
                    )
                    WHERE knowledge_item_id = :aid AND user_id = :uid
                    """
                ),
                {"aid": knowledge_item_id, "uid": user_id, "name": new_name},
            )
            await session.commit()

    async def add_manual_chunk(
        self,
        knowledge_item_id: str,
        user_id: str,
        chunk_text: str,
        embedding: list[float],
        embed_model: str | None,
        knowledge_item_name: str | None = None,
        extra_metadata: dict[str, Any] | None = None,
    ) -> str:
        """插入一个人工精选的分块（使用 KB 绑定的模型嵌入）。

        返回新的分块 id（内容哈希——重复文本通过 ON CONFLICT 实现幂等）。
        """
        await self._ensure_table()
        from core.infra.database import get_session_factory

        chunk_id = _hash_chunk_id(chunk_text, knowledge_item_id)
        emb_str = _vector_literal(embedding)
        metadata = {
            "knowledge_item_id": knowledge_item_id,
            **({"knowledge_item_name": knowledge_item_name} if knowledge_item_name else {}),
            "embed_model": embed_model,
            "manual": True,
            **(extra_metadata or {}),
        }
        factory = get_session_factory()
        async with factory() as session:
            await session.execute(
                text(
                    f"""
                    INSERT INTO vector_chunks
                        (id, session_id, run_id, text, tags, embedding,
                         user_id, knowledge_item_id, metadata, embed_model, enabled)
                    VALUES (:id, :sid, '', :txt, '{{}}', CAST(:emb AS {PG_TYPE}),
                            :uid, :aid, CAST(:meta AS jsonb), :em, TRUE)
                    ON CONFLICT (id) DO UPDATE
                    SET text = EXCLUDED.text,
                        embedding = EXCLUDED.embedding,
                        embed_model = EXCLUDED.embed_model,
                        enabled = TRUE,
                        metadata = EXCLUDED.metadata
                    """
                ),
                {
                    "id": chunk_id,
                    "sid": f"knowledge_item:{knowledge_item_id}",
                    "txt": chunk_text,
                    "emb": emb_str,
                    "uid": user_id,
                    "aid": knowledge_item_id,
                    "meta": json.dumps(metadata, ensure_ascii=False),
                    "em": embed_model,
                },
            )
            await session.commit()
        return chunk_id

    async def set_chunk_enabled(
        self, chunk_id: str, knowledge_item_id: str, user_id: str, enabled: bool
    ) -> bool:
        """软禁用/启用单个分块（禁用后不参与检索）。"""
        await self._ensure_table()
        from core.infra.database import get_session_factory

        factory = get_session_factory()
        async with factory() as session:
            if not await self._chunk_owner_ok(session, chunk_id, knowledge_item_id, user_id):
                return False
            await session.execute(
                text(
                    "UPDATE vector_chunks SET enabled = :en "
                    "WHERE id = :cid AND knowledge_item_id = :aid AND user_id = :uid"
                ),
                {"en": enabled, "cid": chunk_id, "aid": knowledge_item_id, "uid": user_id},
            )
            await session.commit()
            return True

    async def delete_chunk(self, chunk_id: str, knowledge_item_id: str, user_id: str) -> bool:
        """硬删除单个精选分块。"""
        await self._ensure_table()
        from core.infra.database import get_session_factory

        factory = get_session_factory()
        async with factory() as session:
            if not await self._chunk_owner_ok(session, chunk_id, knowledge_item_id, user_id):
                return False
            await session.execute(
                text(
                    "DELETE FROM vector_chunks "
                    "WHERE id = :cid AND knowledge_item_id = :aid AND user_id = :uid"
                ),
                {"cid": chunk_id, "aid": knowledge_item_id, "uid": user_id},
            )
            await session.commit()
            return True
