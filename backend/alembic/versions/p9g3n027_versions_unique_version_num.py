"""为 versions 添加唯一约束 (resource_type, resource_id, version_num)。

Revision ID: p9g3n027
Revises: p9g3n026
Create Date: 2026-08-26

``create_version`` 不加锁地计算 ``max(version_num) + 1``；在
多实例部署中，两个写入方可能为同一资源生成相同的
version_num（QA A4-05）。唯一索引让竞态在数据库层直接
报错，从而让 repository 的 savepoint 重试重新计算，而不是
静默持久化重复版本号。

若历史数据中存在重复项则直接报错 —— 这是必须人工解决的
数据完整性问题，不能被掩盖。

与此前若干迁移一样幂等：在全新库和旧库上都安全。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = 'p9g3n027'
down_revision: str | None = 'p9g3n026'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_INDEX_NAME = 'ux_versions_resource_version'


def _index_exists(inspector: sa.Inspector, table: str, name: str) -> bool:
    return any(i['name'] == name for i in inspector.get_indexes(table))


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if inspector.has_table('versions') and not _index_exists(
        inspector, 'versions', _INDEX_NAME
    ):
        op.create_index(
            _INDEX_NAME,
            'versions',
            ['resource_type', 'resource_id', 'version_num'],
            unique=True,
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if inspector.has_table('versions') and _index_exists(
        inspector, 'versions', _INDEX_NAME
    ):
        op.drop_index(_INDEX_NAME, table_name='versions')
