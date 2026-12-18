"""p9g3n042：新增页级 OCR 缓存表 ocr_page_cache。

Revision ID: p9g3n042
Revises: p9g3n041
Create Date: 2026-12-19

迁移范围：
- 新建 ocr_page_cache 表（file_hash + page_index + model 唯一），
  缓存扫描页 OCR 结果，让预览、索引、重建索引复用同一页识别结果。
- 运行期 bootstrap 的 create_all 也会自动建表；本迁移用于已上线库平滑升级。
"""

import sqlalchemy as sa
from alembic import op

revision = "p9g3n042"
down_revision = "p9g3n041"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    if sa.inspect(bind).has_table("ocr_page_cache"):
        return
    op.create_table(
        "ocr_page_cache",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("file_hash", sa.String(length=64), nullable=False),
        sa.Column("page_index", sa.Integer(), nullable=False),
        sa.Column("model", sa.String(length=128), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("file_hash", "page_index", "model", name="uq_ocr_page_cache_key"),
    )
    op.create_index("ix_ocr_page_cache_file_hash", "ocr_page_cache", ["file_hash"])


def downgrade() -> None:
    bind = op.get_bind()
    if sa.inspect(bind).has_table("ocr_page_cache"):
        op.drop_table("ocr_page_cache")
