"""附件与会话解耦：新增 user_id 列，session_id 可为空。

会话建立前的上传（第一条消息在会话存在前就携带文件）归上传者
所有；session_id 在创建 run 时再绑定。
"""

import sqlalchemy as sa
from alembic import op

revision = "p9g3n008"
down_revision = "p9g3n007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "attachments",
        sa.Column("user_id", sa.String(length=128), nullable=True),
    )
    with op.batch_alter_table("attachments") as batch_op:
        batch_op.alter_column(
            "session_id",
            existing_type=sa.String(length=36),
            nullable=True,
        )
    op.create_index("ix_attachments_user_id", "attachments", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_attachments_user_id", table_name="attachments")
    with op.batch_alter_table("attachments") as batch_op:
        batch_op.alter_column(
            "session_id",
            existing_type=sa.String(length=36),
            nullable=False,
        )
    op.drop_column("attachments", "user_id")
