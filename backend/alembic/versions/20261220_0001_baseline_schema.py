"""基线 schema：一次性建立当前全部业务表与向量检索结构。

Revision ID: 20261220_0001
Create Date: 2026-12-19

迁移历史已压缩为单一基线：全新数据库执行一次迁移即可得到当前 schema。
PostgreSQL 需要的 pgvector / pg_trgm 扩展、vector_chunks 表及专用索引
在基线中显式创建；其余 ORM 表由 SQLAlchemy metadata 统一创建。
"""

from collections.abc import Sequence

from alembic import op

revision: str = "20261220_0001"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


_VECTOR_TABLE_SQL = """
CREATE TABLE IF NOT EXISTS vector_chunks (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    run_id TEXT,
    text TEXT NOT NULL,
    tags TEXT[] DEFAULT '{}',
    embedding halfvec(4000),
    user_id TEXT NOT NULL DEFAULT '',
    knowledge_item_id TEXT,
    metadata JSONB,
    embed_model TEXT,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    embedded_at TIMESTAMPTZ
)
"""

_VECTOR_INDEX_SQL = (
    "CREATE INDEX IF NOT EXISTS idx_vector_chunks_embedding "
    "ON vector_chunks USING hnsw (embedding halfvec_cosine_ops)",
    "CREATE INDEX IF NOT EXISTS idx_vector_chunks_text_trgm "
    "ON vector_chunks USING gin (text gin_trgm_ops)",
    "CREATE INDEX IF NOT EXISTS idx_vector_chunks_knowledge_item_id "
    "ON vector_chunks (knowledge_item_id)",
    "CREATE INDEX IF NOT EXISTS idx_vector_chunks_user_session "
    "ON vector_chunks (user_id, session_id)",
    "CREATE INDEX IF NOT EXISTS idx_vector_chunks_user_knowledge_item "
    "ON vector_chunks (user_id, knowledge_item_id)",
    "CREATE INDEX IF NOT EXISTS idx_vector_chunks_user_embed_model "
    "ON vector_chunks (user_id, embed_model) WHERE enabled",
)


def _metadata():
    import orm  # noqa: F401  # 导入以注册全部 ORM 表
    from core.base import Base

    return Base.metadata


def upgrade() -> None:
    bind = op.get_bind()
    metadata = _metadata()
    metadata.create_all(bind=bind, checkfirst=True)
    if bind.dialect.name != "postgresql":
        return

    op.execute("CREATE EXTENSION IF NOT EXISTS vector")
    op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
    op.execute(_VECTOR_TABLE_SQL)
    for statement in _VECTOR_INDEX_SQL:
        op.execute(statement)


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("DROP TABLE IF EXISTS vector_chunks")
    metadata = _metadata()
    metadata.drop_all(bind=bind, checkfirst=True)
