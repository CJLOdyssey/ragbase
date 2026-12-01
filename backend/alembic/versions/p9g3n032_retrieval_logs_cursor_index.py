"""retrieval_logs 复合索引补 id，支撑游标分页。

Revision ID: p9g3n032
Revises: p9g3n031
Create Date: 2026-11-30

游标分页按 ``(created_at, id) < (?, ?)`` 定位并倒序取 ``page_size`` 行。
原索引 (user_id, created_at) 缺 id 列，边界同秒时需要额外比较与回表；
补成 (user_id, created_at, id) 后索引本身即可完成定位与排序。

与既有迁移一致：幂等，新库与旧库都安全。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = 'p9g3n032'
down_revision: str | None = 'p9g3n031'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_OLD = 'ix_retrieval_logs_user_created'
_NEW = 'ix_retrieval_logs_user_created_id'


def _indexes(inspector: sa.Inspector, table: str) -> set[str]:
    return {i['name'] for i in inspector.get_indexes(table)}


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table('retrieval_logs'):
        return
    names = _indexes(inspector, 'retrieval_logs')
    if _NEW not in names:
        op.create_index(_NEW, 'retrieval_logs', ['user_id', 'created_at', 'id'])
    # 新索引以旧索引列为前缀，旧索引不再需要
    if _OLD in names:
        op.drop_index(_OLD, table_name='retrieval_logs')


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table('retrieval_logs'):
        return
    names = _indexes(inspector, 'retrieval_logs')
    if _OLD not in names:
        op.create_index(_OLD, 'retrieval_logs', ['user_id', 'created_at'])
    if _NEW in names:
        op.drop_index(_NEW, table_name='retrieval_logs')
