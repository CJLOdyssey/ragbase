"""新增 assets.tags —— 用户整理的标签，在索引时注入分块标签。

Revision ID: p9g3n022
Revises: p9g3n021
Create Date: 2026-08-24

支持基于标签的检索过滤（搜索层已支持 tag_filter
支路）。sqlite 用 JSON、postgres 用 JSONB，沿用
capabilities 列的模式。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision: str = 'p9g3n022'
down_revision: str | None = 'p9g3n021'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    cols = {c['name'] for c in inspector.get_columns('assets')}
    if 'tags' not in cols:
        op.add_column(
            'assets',
            sa.Column('tags', JSONB().with_variant(sa.JSON(), 'sqlite'),
                      nullable=False, server_default='[]'),
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    cols = {c['name'] for c in inspector.get_columns('assets')}
    if 'tags' in cols:
        op.drop_column('assets', 'tags')
