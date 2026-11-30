"""新增 knowledge_bases 表和 asset 的 knowledge_base_id 列。

Revision ID: p9g3n016
Revises: p9g3n015
Create Date: 2026-08-18

新增多知识库隔离支持：
- 新增 `knowledge_bases` 表，用于用户级知识库分组
- 在 `assets` 表新增 `knowledge_base_id` 列，用于指定所属知识库

幂等：对已存在的 `knowledge_bases` 表（在本迁移编写前
通过其他途径创建）做了防护，因此在全新库和旧库上都可安全
运行。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = 'p9g3n016'
down_revision: str | None = 'p9g3n015'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table('knowledge_bases'):
        op.create_table(
            'knowledge_bases',
            sa.Column('id', sa.String(36), primary_key=True),
            sa.Column('user_id', sa.String(36), nullable=False, index=True),
            sa.Column('name', sa.String(256), nullable=False),
            sa.Column('description', sa.Text(), server_default=''),
            sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now()),
            sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now()),
        )

    cols = {c['name'] for c in inspector.get_columns('assets')}
    if 'knowledge_base_id' not in cols:
        op.add_column(
            'assets',
            sa.Column('knowledge_base_id', sa.String(36), nullable=True, index=True),
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    cols = {c['name'] for c in inspector.get_columns('assets')}
    if 'knowledge_base_id' in cols:
        # 先删除索引——SQLite 不允许直接删除带索引的列。
        indexes = {i['name'] for i in inspector.get_indexes('assets')}
        if 'ix_assets_knowledge_base_id' in indexes:
            op.drop_index('ix_assets_knowledge_base_id', table_name='assets')
        op.drop_column('assets', 'knowledge_base_id')
    if inspector.has_table('knowledge_bases'):
        op.drop_table('knowledge_bases')
