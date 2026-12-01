"""为 retrieval_logs 添加联合索引 (user_id, created_at)。

Revision ID: p9g3n026
Revises: p9g3n025
Create Date: 2026-08-26

监控/检索日志的热点查询使用 ``WHERE user_id = ? AND
created_at BETWEEN ? AND ?`` 过滤。两个单列索引迫使规划器
只能选其一、其余条件事后过滤（QA A5-12）；联合索引可在
大表上一次定位就满足两个谓词。

与此前若干迁移一样幂等：在全新库和旧库上都安全。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = 'p9g3n026'
down_revision: str | None = 'p9g3n025'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_INDEX_NAME = 'ix_retrieval_logs_user_created'


def _index_exists(inspector: sa.Inspector, table: str, name: str) -> bool:
    return any(i['name'] == name for i in inspector.get_indexes(table))


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if inspector.has_table('retrieval_logs') and not _index_exists(
        inspector, 'retrieval_logs', _INDEX_NAME
    ):
        op.create_index(_INDEX_NAME, 'retrieval_logs', ['user_id', 'created_at'])


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if inspector.has_table('retrieval_logs') and _index_exists(
        inspector, 'retrieval_logs', _INDEX_NAME
    ):
        op.drop_index(_INDEX_NAME, table_name='retrieval_logs')
