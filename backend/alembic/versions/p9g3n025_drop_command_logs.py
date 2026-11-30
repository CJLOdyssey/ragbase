"""删除 command_logs 表 —— 无人使用的骨架遗留物。

Revision ID: p9g3n025
Revises: p9g3n024
Create Date: 2026-08-26

命令日志功能从未接通：repository 的 ``log_command`` 没有调用方，
已被移除（QA A4-04），该表因此没有任何写入路径。同一变更中
也移除了 ORM 模型（CommandLogDB），使全新 ``create_all()``
数据库不再创建它；本次迁移则从由更早 Alembic 版本创建的
库中删除它。

与此前若干迁移一样幂等：在全新库和旧库上都安全。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = 'p9g3n025'
down_revision: str | None = 'p9g3n024'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if not inspector.has_table('command_logs'):
        return
    index_names = {i['name'] for i in inspector.get_indexes('command_logs')}
    if 'ix_command_logs_session_id' in index_names:
        op.drop_index('ix_command_logs_session_id', table_name='command_logs')
    op.drop_table('command_logs')


def downgrade() -> None:
    """完全按照 3a5020dfb72d 的定义重建该表。"""
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if inspector.has_table('command_logs'):
        return
    op.create_table(
        'command_logs',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column(
            'session_id',
            sa.String(36),
            sa.ForeignKey('sessions.id', ondelete='CASCADE'),
            nullable=False,
        ),
        sa.Column('command_id', sa.String(64), nullable=False),
        sa.Column('command_name', sa.String(64), nullable=False),
        sa.Column('payload', sa.Text(), nullable=False),
        sa.Column('result', sa.Text(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index('ix_command_logs_session_id', 'command_logs', ['session_id'])
