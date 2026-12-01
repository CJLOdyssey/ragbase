"""为 audit_logs 添加请求上下文字段。

Revision ID: p9g3n030
Revises: p9g3n029
Create Date: 2026-09-13

新增 ``user_name`` / ``client_ip`` / ``user_agent`` / ``request_id``，
使审计记录携带已认证用户和请求来源。由 AuthMiddleware 通过
``core.audit.set_audit_context`` 填充。

幂等：在全新库和旧库上都安全。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = 'p9g3n030'
down_revision: str | None = 'p9g3n029'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_COLUMNS: tuple[tuple[str, sa.types.TypeEngine[str]], ...] = (
    ('user_name', sa.String(length=64)),
    ('client_ip', sa.String(length=64)),
    ('user_agent', sa.String(length=255)),
    ('request_id', sa.String(length=36)),
)


def _column_exists(inspector: sa.Inspector, table: str, column: str) -> bool:
    return any(c['name'] == column for c in inspector.get_columns(table))


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table('audit_logs'):
        return
    for name, type_ in _COLUMNS:
        if not _column_exists(inspector, 'audit_logs', name):
            # server_default 使旧数据在 NOT NULL 下仍有效；
            # 新行由 ORM 提供 ''。
            op.add_column(
                'audit_logs',
                sa.Column(name, type_, nullable=False, server_default=''),
            )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table('audit_logs'):
        return
    for name, _ in _COLUMNS:
        if _column_exists(inspector, 'audit_logs', name):
            op.drop_column('audit_logs', name)
