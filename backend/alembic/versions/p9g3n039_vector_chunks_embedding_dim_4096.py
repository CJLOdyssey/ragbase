"""p9g3n039：向量列宽跟随 EMBEDDING_DIM 收敛到 4096 维。

Revision ID: p9g3n039
Revises: p9g3n038
Create Date: 2026-12-18

迁移范围：
- vector_chunks.embedding：vector(1024) -> vector(4096)，与 Qwen3-Embedding 系列
  （含 Qwen3-VL-Embedding-8B）的原生输出维度对齐，避免「expected 1024 dimensions,
  not 4096」的入库失败。
- 列宽变化后旧向量不可用，因此先清空 vector_chunks 内的历史向量；知识条目标记为
  未索引（indexed=false、清空 index_error），由用户在列表页重建索引即可补齐。
- pgvector 的 HNSW / IVFFlat 只支持不超过 2000 维，这里不再创建近似索引；
  检索退化为顺序扫描（数据量小时可接受），需要更低延迟可把 EMBEDDING_DIM
  调成 1024/1536 后重跑一次同类迁移。

非 PostgreSQL（SQLite 开发/测试回退）不做任何操作。
"""

import contextlib

import sqlalchemy as sa
from alembic import op

revision = "p9g3n039"
down_revision = "p9g3n038"
branch_labels = None
depends_on = None

_TARGET_DIM = 4096
_PREVIOUS_DIM = 1024
_INDEX_NAME = "idx_vector_chunks_embedding"


def _has_table(name: str) -> bool:
    """表不存在时跳过，兼容仅由运行时 bootstrap 建表的部署。"""
    result = op.get_bind().execute(sa.text(f"SELECT to_regclass('{name}')"))
    return result.scalar() is not None


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return
    if not _has_table("vector_chunks"):
        return

    # 1) 维度变更必须重建索引：旧索引绑定在 vector(1024) 上。
    op.execute(f"DROP INDEX IF EXISTS {_INDEX_NAME}")
    # 2) 旧向量维度不兼容，无法隐式转换，先清空再改列宽。
    op.execute("DELETE FROM vector_chunks")
    op.execute(
        f"ALTER TABLE vector_chunks ALTER COLUMN embedding TYPE vector({_TARGET_DIM})"
    )
    # 3) 旧分块已删除，条目回到未索引状态，等待用户重建索引。
    if _has_table("knowledge_items"):
        op.execute("UPDATE knowledge_items SET indexed = false, index_error = NULL")


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return
    if not _has_table("vector_chunks"):
        return

    op.execute(f"DROP INDEX IF EXISTS {_INDEX_NAME}")
    op.execute("DELETE FROM vector_chunks")
    op.execute(
        f"ALTER TABLE vector_chunks ALTER COLUMN embedding TYPE vector({_PREVIOUS_DIM})"
    )
    with contextlib.suppress(Exception):
        op.execute(
            f"CREATE INDEX IF NOT EXISTS {_INDEX_NAME} "
            "ON vector_chunks USING hnsw (embedding vector_cosine_ops)"
        )
    if _has_table("knowledge_items"):
        op.execute("UPDATE knowledge_items SET indexed = false, index_error = NULL")
