"""p9g3n037：users.last_active_at —— 记录最近一次成功认证/操作时间。

Revision ID: p9g3n037
Revises: p9g3n036
Create Date: 2026-12-08

迁移范围：
- 新增 ``users.last_active_at``（可空，timestamptz）。
  登录、刷新令牌与节流后的受保护请求会更新该字段；
  从未登录过的历史账号保持 NULL，由界面显示「从未登录」。
- 同时建立索引，支持用户列表按活跃时间排序。
"""

import sqlalchemy as sa
from alembic import op

revision = "p9g3n037"
down_revision = "p9g3n036"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("last_active_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index(
        "ix_users_last_active_at", "users", ["last_active_at"], unique=False
    )


def downgrade() -> None:
    op.drop_index("ix_users_last_active_at", table_name="users")
    op.drop_column("users", "last_active_at")
