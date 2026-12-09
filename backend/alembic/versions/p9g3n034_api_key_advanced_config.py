"""p9g3n034：API Key 增加每模型高级配置。

Revision ID: p9g3n034
Revises: p9g3n033
Create Date: 2026-12-05

迁移范围：
- user_api_keys.advanced_config：JSON/JSONB，按模型保存 caps/context/params。
- 可空；旧数据无需回填，编辑弹窗按默认值渲染。
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "p9g3n034"
down_revision = "p9g3n033"
branch_labels = None
depends_on = None


def _json_type() -> sa.types.TypeEngine:
    if op.get_bind().dialect.name == "postgresql":
        return postgresql.JSONB(astext_type=sa.Text())
    return sa.JSON()


def upgrade() -> None:
    op.add_column(
        "user_api_keys",
        sa.Column(
            "advanced_config",
            _json_type(),
            nullable=True,
            comment="per-model advanced settings (caps/context/params)",
        ),
    )


def downgrade() -> None:
    op.drop_column("user_api_keys", "advanced_config")
