"""knowledge_items: 增加持久化索引状态 index_status

Revision ID: p9g3n045
Revises: p9g3n044
Create Date: 2026-12-19
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "p9g3n045"
down_revision = "p9g3n044"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "knowledge_items",
        sa.Column(
            "index_status",
            sa.String(length=16),
            nullable=False,
            server_default="pending",
        ),
    )
    op.execute(
        """
        UPDATE knowledge_items
        SET index_status = CASE
            WHEN indexed IS TRUE THEN 'indexed'
            WHEN index_error IS NOT NULL THEN 'failed'
            ELSE 'pending'
        END
        """
    )


def downgrade() -> None:
    op.drop_column("knowledge_items", "index_status")
