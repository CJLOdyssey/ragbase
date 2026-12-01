"""为 assets 表添加 format 列。

Revision ID: p9g3n028
Revises: p9g3n027
Create Date: 2026-09-01

新增 `format` 列（文件扩展名：pdf、docx、png 等），用于存储
具体文件格式，便于精确过滤和展示。

同时更新 `asset_type` 的 CHECK 约束，在已有的 `document` 和
`image` 之外支持新的 `data` 类别（xlsx、csv、xls）。

幂等：在全新库和旧库上都安全。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = 'p9g3n028'
down_revision: str | None = 'p9g3n027'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _column_exists(inspector: sa.Inspector, table: str, column: str) -> bool:
    return any(c['name'] == column for c in inspector.get_columns(table))


def _constraint_exists(inspector: sa.Inspector, table: str, name: str) -> bool:
    return any(c['name'] == name for c in inspector.get_check_constraints(table))


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    # 1. 添加 format 列
    if inspector.has_table('assets') and not _column_exists(inspector, 'assets', 'format'):
        op.add_column(
            'assets',
            sa.Column('format', sa.String(16), nullable=True, comment='File extension: pdf, docx, png, etc.'),
        )

    # 2. 更新 asset_type CHECK 约束以支持 'data' 类别
    if inspector.has_table('assets') and _constraint_exists(inspector, 'assets', 'chk_assets_asset_type'):
        op.drop_constraint('chk_assets_asset_type', 'assets', type_='check')

    if inspector.has_table('assets') and not _constraint_exists(inspector, 'assets', 'chk_assets_asset_type'):
        op.create_check_constraint(
            'chk_assets_asset_type',
            'assets',
            "asset_type IN ('document', 'image', 'data')",
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    # 1. 将 asset_type CHECK 约束还原为原值
    if inspector.has_table('assets') and _constraint_exists(inspector, 'assets', 'chk_assets_asset_type'):
        op.drop_constraint('chk_assets_asset_type', 'assets', type_='check')

    if inspector.has_table('assets') and not _constraint_exists(inspector, 'assets', 'chk_assets_asset_type'):
        op.create_check_constraint(
            'chk_assets_asset_type',
            'assets',
            "asset_type IN ('document', 'image')",
        )

    # 2. 删除 format 列
    if inspector.has_table('assets') and _column_exists(inspector, 'assets', 'format'):
        op.drop_column('assets', 'format')
