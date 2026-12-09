"""p9g3n033：将 assets 全栈重命名为 knowledge_items。

Revision ID: p9g3n033
Revises: p9g3n032
Create Date: 2026-12-04

迁移范围：
- assets -> knowledge_items
- asset_type -> knowledge_item_type
- vector_chunks.asset_id -> vector_chunks.knowledge_item_id
- vector_chunks.metadata.asset_name -> knowledge_item_name
- retrieval_logs.sources[].asset_id/asset_name -> knowledge_item_id/knowledge_item_name
- 旧 session_id 前缀 asset: -> knowledge_item:
- 相关索引名同步重命名

SQLite 仅做表/列重命名；JSON 文本字段在 SQLite 中保持原样，
因为本地开发数据不承载生产检索日志。
"""

from alembic import op

revision = "p9g3n033"
down_revision = "p9g3n032"
branch_labels = None
depends_on = None


def _rename_sources_postgres(table: str) -> None:
    op.execute(
        f"""
        UPDATE {table}
        SET sources = COALESCE((
            SELECT jsonb_agg(
                (elem - 'asset_id' - 'asset_name') ||
                jsonb_build_object(
                    'knowledge_item_id', elem->'asset_id',
                    'knowledge_item_name', elem->'asset_name'
                )
                ORDER BY ordinality
            )::text
            FROM jsonb_array_elements(sources::jsonb)
                 WITH ORDINALITY AS t(elem, ordinality)
        ), '[]')
        WHERE sources IS NOT NULL
          AND sources <> ''
          AND sources::jsonb IS NOT NULL
          AND jsonb_typeof(sources::jsonb) = 'array'
        """
    )


def _restore_sources_postgres(table: str) -> None:
    op.execute(
        f"""
        UPDATE {table}
        SET sources = COALESCE((
            SELECT jsonb_agg(
                (elem - 'knowledge_item_id' - 'knowledge_item_name') ||
                jsonb_build_object(
                    'asset_id', elem->'knowledge_item_id',
                    'asset_name', elem->'knowledge_item_name'
                )
                ORDER BY ordinality
            )::text
            FROM jsonb_array_elements(sources::jsonb)
                 WITH ORDINALITY AS t(elem, ordinality)
        ), '[]')
        WHERE sources IS NOT NULL
          AND sources <> ''
          AND sources::jsonb IS NOT NULL
          AND jsonb_typeof(sources::jsonb) = 'array'
        """
    )


def _rename_postgres() -> None:
    op.rename_table("assets", "knowledge_items")
    op.alter_column(
        "knowledge_items", "asset_type", new_column_name="knowledge_item_type"
    )

    for old, new in (
        ("ix_assets_user_id", "ix_knowledge_items_user_id"),
        ("ix_assets_knowledge_base_id", "ix_knowledge_items_knowledge_base_id"),
        ("ix_assets_name", "ix_knowledge_items_name"),
    ):
        op.execute(f"ALTER INDEX IF EXISTS {old} RENAME TO {new}")

    # 向量表：列与索引
    op.execute(
        "ALTER TABLE vector_chunks RENAME COLUMN asset_id TO knowledge_item_id"
    )
    op.execute(
        "ALTER INDEX IF EXISTS idx_vector_chunks_asset_id "
        "RENAME TO idx_vector_chunks_knowledge_item_id"
    )

    # 旧数据的 session_id 前缀（运行时旧格式为 asset:<id>）
    op.execute(
        "UPDATE vector_chunks SET session_id = 'knowledge_item:' || substr(session_id, 7) "
        "WHERE session_id LIKE 'asset:%'"
    )

    # 上传目录同步改名：uploads/assets -> uploads/knowledge_items。
    # 同时覆盖 POSIX 与 Windows 两种路径分隔符，避免本地开发库路径失效。
    op.execute(
        r"""
        UPDATE knowledge_items
        SET storage_path = replace(
            replace(storage_path, 'uploads/assets', 'uploads/knowledge_items'),
            'uploads\assets', 'uploads/knowledge_items'
        )
        WHERE storage_path LIKE '%uploads/assets%'
           OR storage_path LIKE '%uploads\assets%'
        """
    )

    # 向量 metadata 键
    op.execute(
        "UPDATE vector_chunks SET metadata = "
        "(metadata - 'asset_name') || "
        "jsonb_build_object('knowledge_item_name', metadata->'asset_name') "
        "WHERE metadata ? 'asset_name'"
    )

    # 所有 sources JSON 文本：检索日志、反馈快照、影子检索、聊天消息
    for table in (
        "retrieval_logs",
        "feedback_logs",
        "shadow_retrieval_logs",
        "chat_messages",
    ):
        _rename_sources_postgres(table)


def _downgrade_postgres() -> None:
    for table in (
        "retrieval_logs",
        "feedback_logs",
        "shadow_retrieval_logs",
        "chat_messages",
    ):
        _restore_sources_postgres(table)
    op.execute(
        "UPDATE vector_chunks SET metadata = "
        "(metadata - 'knowledge_item_name') || "
        "jsonb_build_object('asset_name', metadata->'knowledge_item_name') "
        "WHERE metadata ? 'knowledge_item_name'"
    )
    op.execute(
        "UPDATE vector_chunks SET session_id = 'asset:' || substr(session_id, 16) "
        "WHERE session_id LIKE 'knowledge_item:%'"
    )
    op.execute(
        r"""
        UPDATE knowledge_items
        SET storage_path = replace(
            replace(storage_path, 'uploads/knowledge_items', 'uploads/assets'),
            'uploads\knowledge_items', 'uploads\assets'
        )
        WHERE storage_path LIKE '%uploads/knowledge_items%'
           OR storage_path LIKE '%uploads\knowledge_items%'
        """
    )
    op.execute(
        "ALTER INDEX IF EXISTS idx_vector_chunks_knowledge_item_id "
        "RENAME TO idx_vector_chunks_asset_id"
    )
    op.execute(
        "ALTER TABLE vector_chunks RENAME COLUMN knowledge_item_id TO asset_id"
    )

    for old, new in (
        ("ix_knowledge_items_user_id", "ix_assets_user_id"),
        ("ix_knowledge_items_knowledge_base_id", "ix_assets_knowledge_base_id"),
        ("ix_knowledge_items_name", "ix_assets_name"),
    ):
        op.execute(f"ALTER INDEX IF EXISTS {old} RENAME TO {new}")

    op.alter_column(
        "knowledge_items", "knowledge_item_type", new_column_name="asset_type"
    )
    op.rename_table("knowledge_items", "assets")


def _sqlite_column_names(table: str) -> set[str]:
    rows = op.get_bind().exec_driver_sql(f"PRAGMA table_info({table})").fetchall()
    return {row[1] for row in rows}


def _sqlite_has_table(table: str) -> bool:
    return bool(
        op.get_bind().exec_driver_sql(f"PRAGMA table_info({table})").fetchall()
    )


def _rename_sources_sqlite(table: str) -> None:
    op.execute(
        f"""
        UPDATE {table}
        SET sources = (
            SELECT json_group_array(
                json_set(
                    json_remove(json_remove(value, '$.asset_id'), '$.asset_name'),
                    '$.knowledge_item_id', json_extract(value, '$.asset_id'),
                    '$.knowledge_item_name', json_extract(value, '$.asset_name')
                )
            )
            FROM json_each({table}.sources)
        )
        WHERE sources IS NOT NULL AND sources <> ''
          AND json_valid(sources) AND json_type(sources) = 'array'
        """
    )


def _restore_sources_sqlite(table: str) -> None:
    op.execute(
        f"""
        UPDATE {table}
        SET sources = (
            SELECT json_group_array(
                json_set(
                    json_remove(json_remove(value, '$.knowledge_item_id'), '$.knowledge_item_name'),
                    '$.asset_id', json_extract(value, '$.knowledge_item_id'),
                    '$.asset_name', json_extract(value, '$.knowledge_item_name')
                )
            )
            FROM json_each({table}.sources)
        )
        WHERE sources IS NOT NULL AND sources <> ''
          AND json_valid(sources) AND json_type(sources) = 'array'
        """
    )


def _rename_sqlite() -> None:
    op.rename_table("assets", "knowledge_items")
    with op.batch_alter_table("knowledge_items") as batch:
        batch.alter_column("asset_type", new_column_name="knowledge_item_type")
    op.execute(
        "UPDATE knowledge_items SET storage_path = "
        "replace(replace(storage_path, 'uploads/assets', 'uploads/knowledge_items'), "
        "'uploads\\assets', 'uploads/knowledge_items') "
        "WHERE storage_path LIKE '%uploads/assets%' "
        "OR storage_path LIKE '%uploads\\assets%'"
    )

    if "asset_id" in _sqlite_column_names("vector_chunks"):
        op.execute(
            "ALTER TABLE vector_chunks RENAME COLUMN asset_id TO knowledge_item_id"
        )
    op.execute(
        "UPDATE vector_chunks SET session_id = 'knowledge_item:' || substr(session_id, 7) "
        "WHERE session_id LIKE 'asset:%'"
    )
    op.execute(
        "UPDATE vector_chunks SET metadata = "
        "json_set(json_remove(metadata, '$.asset_name'), "
        "'$.knowledge_item_name', json_extract(metadata, '$.asset_name')) "
        "WHERE metadata IS NOT NULL AND json_valid(metadata) "
        "AND json_extract(metadata, '$.asset_name') IS NOT NULL"
    )
    for table in (
        "retrieval_logs",
        "feedback_logs",
        "shadow_retrieval_logs",
        "chat_messages",
    ):
        if _sqlite_has_table(table):
            _rename_sources_sqlite(table)


def _downgrade_sqlite() -> None:
    for table in (
        "retrieval_logs",
        "feedback_logs",
        "shadow_retrieval_logs",
        "chat_messages",
    ):
        if _sqlite_has_table(table):
            _restore_sources_sqlite(table)
    op.execute(
        "UPDATE vector_chunks SET metadata = "
        "json_set(json_remove(metadata, '$.knowledge_item_name'), "
        "'$.asset_name', json_extract(metadata, '$.knowledge_item_name')) "
        "WHERE metadata IS NOT NULL AND json_valid(metadata) "
        "AND json_extract(metadata, '$.knowledge_item_name') IS NOT NULL"
    )
    op.execute(
        "UPDATE vector_chunks SET session_id = 'asset:' || substr(session_id, 16) "
        "WHERE session_id LIKE 'knowledge_item:%'"
    )
    if "knowledge_item_id" in _sqlite_column_names("vector_chunks"):
        op.execute(
            "ALTER TABLE vector_chunks RENAME COLUMN knowledge_item_id TO asset_id"
        )
    op.execute(
        "UPDATE knowledge_items SET storage_path = "
        "replace(replace(storage_path, 'uploads/knowledge_items', 'uploads/assets'), "
        "'uploads\\knowledge_items', 'uploads/assets') "
        "WHERE storage_path LIKE '%uploads/knowledge_items%' "
        "OR storage_path LIKE '%uploads\\knowledge_items%'"
    )
    with op.batch_alter_table("knowledge_items") as batch:
        batch.alter_column("knowledge_item_type", new_column_name="asset_type")
    op.rename_table("knowledge_items", "assets")


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        _rename_postgres()
        return
    if bind.dialect.name == "sqlite":
        _rename_sqlite()


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        _downgrade_postgres()
        return
    if bind.dialect.name == "sqlite":
        _downgrade_sqlite()
