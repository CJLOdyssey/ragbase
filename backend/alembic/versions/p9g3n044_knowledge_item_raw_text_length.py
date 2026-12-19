"""knowledge_items: 增加原文长度 raw_text_length

Revision ID: p9g3n044
Revises: p9g3n043
Create Date: 2026-12-19
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "p9g3n044"
down_revision = "p9g3n043"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "knowledge_items",
        sa.Column("raw_text_length", sa.Integer(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("knowledge_items", "raw_text_length")
