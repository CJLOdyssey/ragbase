"""RAG P0：规范化 vector_chunks，支持企业隔离与混合检索。

新增 user_id（强制隔离键）、asset_id（按资产生命周期）和
metadata（JSONB）列；在已有 pgvector HNSW 检索支路之外，为词法
检索支路启用 pg_trgm（trigram 相似度，GIN 索引）。

SQLite（开发/测试回退方案）不做任何操作 —— rag_store._ensure_table
会在那里创建运行时表；Postgres 的规范 schema 由本次迁移维护。
"""

from alembic import op

revision = "p9g3n006"
down_revision = "p9g3n005"
branch_labels = None
depends_on = None

_FULL_SCHEMA = """
CREATE TABLE IF NOT EXISTS vector_chunks (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    run_id TEXT,
    text TEXT NOT NULL,
    tags TEXT[] DEFAULT '{}',
    embedding vector(1024),
    user_id TEXT NOT NULL DEFAULT '',
    asset_id TEXT,
    metadata JSONB
)
"""


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return

    op.execute("CREATE EXTENSION IF NOT EXISTS vector")
    op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
    op.execute(_FULL_SCHEMA)

    # 已有的表（由旧运行时 _ensure_table 创建）需要
    # 在其上补充新列。
    op.execute("ALTER TABLE vector_chunks ADD COLUMN IF NOT EXISTS user_id TEXT NOT NULL DEFAULT ''")
    op.execute("ALTER TABLE vector_chunks ADD COLUMN IF NOT EXISTS asset_id TEXT")
    op.execute("ALTER TABLE vector_chunks ADD COLUMN IF NOT EXISTS metadata JSONB")

    op.execute(
        "CREATE INDEX IF NOT EXISTS idx_vector_chunks_text_trgm "
        "ON vector_chunks USING gin (text gin_trgm_ops)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS idx_vector_chunks_asset_id "
        "ON vector_chunks (asset_id)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS idx_vector_chunks_user_id "
        "ON vector_chunks (user_id)"
    )

    # 旧素材以 session_id = 'asset:{id}' 建立索引；恢复其
    # 素材关联，使删除级联和单素材重建索引对旧数据生效。
    op.execute(
        "UPDATE vector_chunks SET asset_id = substr(session_id, 7) "
        "WHERE session_id LIKE 'asset:%'"
    )
    # 旧会话记忆分块没有归属者；仅对
    # anonymous/system 路径可见，避免跨用户泄漏。
    op.execute("UPDATE vector_chunks SET user_id = 'anonymous' WHERE user_id = ''")


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return

    op.execute("DROP INDEX IF EXISTS idx_vector_chunks_user_id")
    op.execute("DROP INDEX IF EXISTS idx_vector_chunks_asset_id")
    op.execute("DROP INDEX IF EXISTS idx_vector_chunks_text_trgm")
    op.drop_column("vector_chunks", "metadata")
    op.drop_column("vector_chunks", "asset_id")
    op.drop_column("vector_chunks", "user_id")
