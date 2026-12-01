"""新增 knowledge_bases.embed_model 列。

Revision ID: p9g3n020
Revises: p9g3n019
Create Date: 2026-08-24

将每个知识库绑定到一个 embedding 模型（对齐 Dify/FastGPT）：
同一知识库内的向量必须共享同一个嵌入空间。NULL 仅允许用于
本列出现前创建的旧行 —— 它们在首次编辑前保持全局解析
行为。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = 'p9g3n020'
down_revision: str | None = 'p9g3n019'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    cols = {c['name'] for c in inspector.get_columns('knowledge_bases')}
    if 'embed_model' not in cols:
        op.add_column(
            'knowledge_bases',
            sa.Column('embed_model', sa.Text(), nullable=True),
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    cols = {c['name'] for c in inspector.get_columns('knowledge_bases')}
    if 'embed_model' in cols:
        op.drop_column('knowledge_bases', 'embed_model')
