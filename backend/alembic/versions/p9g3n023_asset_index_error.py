"""新增 assets.index_error —— 将索引失败原因持久化到资产行上。

Revision ID: p9g3n023
Revises: p9g3n022
Create Date: 2026-08-25

此前索引失败信息只存在于 Redis 进度键中（10 分钟 TTL），
因此失败资产刷新后会在 UI 中降级为 "unindexed"。失败的
终态必须落库留存（行业惯例：Dify 的 documents.error /
indexing_status）。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = 'p9g3n023'
down_revision: str | None = 'p9g3n022'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    cols = {c['name'] for c in inspector.get_columns('assets')}
    if 'index_error' not in cols:
        op.add_column('assets', sa.Column('index_error', sa.Text(), nullable=True))


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    cols = {c['name'] for c in inspector.get_columns('assets')}
    if 'index_error' in cols:
        op.drop_column('assets', 'index_error')
