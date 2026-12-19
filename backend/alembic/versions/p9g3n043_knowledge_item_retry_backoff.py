"""knowledge_items: 增加索引失败重试次数与退避时间

Revision ID: p9g3n043
Revises: p9g3n042
Create Date: 2026-12-19
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision = "p9g3n043"
down_revision = "p9g3n042"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "knowledge_items",
        sa.Column(
            "index_retry_count",
            sa.Integer(),
            nullable=False,
            server_default="0",
        ),
    )
    op.add_column(
        "knowledge_items",
        sa.Column("index_next_retry_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("knowledge_items", "index_next_retry_at")
    op.drop_column("knowledge_items", "index_retry_count")
