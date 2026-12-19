"""清理旧角色遗留字段：统一消息角色与助手回答字段。

Revision ID: p9g3n047
Revises: p9g3n046
Create Date: 2026-12-19
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "p9g3n047"
down_revision: str | Sequence[str] | None = "p9g3n046"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # 1) project_runs：删除旧角色产物字段，回答快照 code -> answer
    with op.batch_alter_table("project_runs") as batch_op:
        batch_op.drop_column("pm_document")
        batch_op.drop_column("review")
        batch_op.drop_column("approved")
        batch_op.alter_column("code", new_column_name="answer")

    # 2) memory_entries：agent_role -> role，并归一化历史角色与内容类型
    with op.batch_alter_table("memory_entries") as batch_op:
        batch_op.alter_column("agent_role", new_column_name="role")
    op.execute(sa.text("UPDATE memory_entries SET role = 'assistant' WHERE role IS NULL OR role <> 'assistant'"))
    op.execute(
        sa.text(
            "UPDATE memory_entries SET content_type = 'content' "
            "WHERE content_type IN ('pm_document', 'code', 'review')"
        )
    )

    # 3) chat_messages：删除旧发送者名称与轮次字段，并统一历史角色
    with op.batch_alter_table("chat_messages") as batch_op:
        batch_op.drop_column("agent_name")
        batch_op.drop_column("round_number")
    op.execute(
        sa.text(
            "UPDATE chat_messages SET role = 'assistant' "
            "WHERE role IS NULL OR role NOT IN ('user', 'assistant')"
        )
    )

    # 4) project_runs：统一成功状态命名
    op.execute(
        sa.text(
            "UPDATE project_runs SET status = 'completed' "
            "WHERE status IN ('converged', 'max_rounds_reached')"
        )
    )

    # 5) 旧 checkpoint 表与状态列改名，保留已有数据
    op.rename_table("agent_checkpoints", "chat_checkpoints")
    with op.batch_alter_table("chat_checkpoints") as batch_op:
        batch_op.alter_column("agent_state", new_column_name="state_json")


def downgrade() -> None:
    with op.batch_alter_table("chat_checkpoints") as batch_op:
        batch_op.alter_column("state_json", new_column_name="agent_state")
    op.rename_table("chat_checkpoints", "agent_checkpoints")

    with op.batch_alter_table("chat_messages") as batch_op:
        batch_op.add_column(
            sa.Column("agent_name", sa.String(length=64), server_default="Agent", nullable=False)
        )
        batch_op.add_column(
            sa.Column("round_number", sa.Integer(), server_default="1", nullable=False)
        )

    with op.batch_alter_table("memory_entries") as batch_op:
        batch_op.alter_column("role", new_column_name="agent_role")

    op.execute(sa.text("UPDATE project_runs SET status = 'converged' WHERE status = 'completed'"))
    with op.batch_alter_table("project_runs") as batch_op:
        batch_op.alter_column("answer", new_column_name="code")
        batch_op.add_column(sa.Column("pm_document", sa.Text(), server_default="", nullable=False))
        batch_op.add_column(sa.Column("review", sa.Text(), server_default="", nullable=False))
        batch_op.add_column(sa.Column("approved", sa.Boolean(), server_default="f", nullable=False))
