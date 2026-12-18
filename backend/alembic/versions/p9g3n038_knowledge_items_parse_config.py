"""p9g3n038：知识条目保存解析参数快照。

Revision ID: p9g3n038
Revises: p9g3n037
Create Date: 2026-12-18

迁移范围：
- knowledge_items.parse_config：JSON/JSONB，记录该条目最近一次导入时使用的解析参数。
- 可空：旧数据不做回填，为空即按所属知识库默认参数索引。
- 作用：从列表页重建索引 / 失败重试时沿用条目自己的参数，而不是知识库默认值。
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "p9g3n038"
down_revision = "p9g3n037"
branch_labels = None
depends_on = None


def _json_type() -> sa.types.TypeEngine:
    if op.get_bind().dialect.name == "postgresql":
        return postgresql.JSONB(astext_type=sa.Text())
    return sa.JSON()


def upgrade() -> None:
    op.add_column(
        "knowledge_items",
        sa.Column(
            "parse_config",
            _json_type(),
            nullable=True,
            comment="Parsing params snapshot used by the last import; reused on rebuild/retry",
        ),
    )


def downgrade() -> None:
    op.drop_column("knowledge_items", "parse_config")
