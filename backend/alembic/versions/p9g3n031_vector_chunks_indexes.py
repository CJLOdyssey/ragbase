"""为 vector_chunks 补齐组合索引，并把 embed_model 提为独立列。

Revision ID: p9g3n031
Revises: p9g3n030
Create Date: 2026-11-30

RAG 的三种过滤组合（用户+会话、用户+素材、用户+嵌入模型）此前
只能靠单列索引定位再回表过滤；删除会话更是无索引可用。本迁移：
1. 新增 embed_model 列并从 metadata 回填；
2. 建 (user_id, session_id)、(user_id, asset_id)、(user_id, embed_model) 索引；
3. 删除被 (user_id, *) 前缀覆盖的单列 user_id 索引。
索引一律 CONCURRENTLY 建/删，避免长时间持有表锁。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = 'p9g3n031'
down_revision: str | None = 'p9g3n030'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# (索引名, 列, 部分索引条件)
_INDEXES = (
    ('idx_vector_chunks_user_session', ['user_id', 'session_id'], None),
    ('idx_vector_chunks_user_asset', ['user_id', 'asset_id'], None),
    ('idx_vector_chunks_user_embed_model', ['user_id', 'embed_model'], 'enabled'),
)
# 单列 user_id 索引被上面三条的前缀完全覆盖；asset_id 单列索引保留，
# 因为 clear_asset 只按 asset_id 过滤，复合索引的二列顺序服务不了它。
_DROP_ON_UPGRADE = 'idx_vector_chunks_user_id'
_RESTORE_ON_DOWNGRADE = ('idx_vector_chunks_user_id', ['user_id'])


def _index_exists(inspector: sa.Inspector, table: str, name: str) -> bool:
    return any(i['name'] == name for i in inspector.get_indexes(table))


def _create_index_sql(name: str, cols: list[str], where: str | None) -> str:
    body = ', '.join(cols)
    sql = f'CREATE INDEX CONCURRENTLY IF NOT EXISTS {name} ON vector_chunks ({body})'
    return f'{sql} WHERE {where}' if where else sql


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != 'postgresql':
        return
    inspector = sa.inspect(bind)
    if not inspector.has_table('vector_chunks'):
        return

    columns = {c['name'] for c in inspector.get_columns('vector_chunks')}
    if 'embed_model' not in columns:
        op.execute('ALTER TABLE vector_chunks ADD COLUMN IF NOT EXISTS embed_model TEXT')
    op.execute(
        "UPDATE vector_chunks SET embed_model = metadata->>'embed_model' "
        "WHERE metadata ? 'embed_model' AND embed_model IS NULL"
    )

    # CONCURRENTLY 不能在事务块内执行，交由 autocommit_block 单独提交
    with op.get_context().autocommit_block():
        for name, cols, where in _INDEXES:
            op.execute(_create_index_sql(name, cols, where))
        if _index_exists(inspector, 'vector_chunks', _DROP_ON_UPGRADE):
            op.execute(f'DROP INDEX CONCURRENTLY IF EXISTS {_DROP_ON_UPGRADE}')


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != 'postgresql':
        return
    inspector = sa.inspect(bind)
    if not inspector.has_table('vector_chunks'):
        return

    with op.get_context().autocommit_block():
        for name, _cols, _where in _INDEXES:
            op.execute(f'DROP INDEX CONCURRENTLY IF EXISTS {name}')
        name, cols = _RESTORE_ON_DOWNGRADE
        op.execute(_create_index_sql(name, cols, None))

    columns = {c['name'] for c in inspector.get_columns('vector_chunks')}
    if 'embed_model' in columns:
        op.drop_column('vector_chunks', 'embed_model')
