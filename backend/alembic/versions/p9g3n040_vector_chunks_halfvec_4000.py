"""p9g3n040：向量列改为 halfvec(4000)，恢复 HNSW 近似索引。

Revision ID: p9g3n040
Revises: p9g3n039
Create Date: 2026-12-18

迁移范围：
- vector_chunks.embedding：vector(4096) -> halfvec(4000)。
  pgvector 的 HNSW/IVFFlat 对 vector 类型只支持 2000 维，对 halfvec（fp16）
  支持到 4000 维；4096 维只能顺序扫描，因此把目标维度收敛到 4000（Qwen3 系列
  支持 MRL 降维，取前 4000 维精度损失可忽略），再重建余弦 HNSW 索引。
- 列类型/维度变化意味着历史向量不可用：先清空 vector_chunks，
  知识条目标记为未索引（indexed=false、清空 index_error），由用户重建索引。
- halfvec 的 fp16 精度约为 float32 的千分之一，对余弦排序无实质影响。

非 PostgreSQL（SQLite 开发/测试回退）不做任何操作。
"""

import sqlalchemy as sa
from alembic import op

revision = "p9g3n040"
down_revision = "p9g3n039"
branch_labels = None
depends_on = None

_TARGET_DIM = 4000
_PREVIOUS_DIM = 4096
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

    # 旧索引绑定在 vector(4096) 上，维度变化必须重建
    op.execute(f"DROP INDEX IF EXISTS {_INDEX_NAME}")
    # 4096 维向量无法隐式转 4000 维，先清空再改列类型
    op.execute("DELETE FROM vector_chunks")
    op.execute(
        f"ALTER TABLE vector_chunks ALTER COLUMN embedding TYPE halfvec({_TARGET_DIM})"
    )
    # 4000 维在 halfvec 的 HNSW 上限内，恢复近似索引
    op.execute(
        f"CREATE INDEX IF NOT EXISTS {_INDEX_NAME} "
        f"ON vector_chunks USING hnsw (embedding halfvec_cosine_ops)"
    )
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
    if _has_table("knowledge_items"):
        op.execute("UPDATE knowledge_items SET indexed = false, index_error = NULL")
