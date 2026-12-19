"""清理旧多角色遗留字段：统一消息、运行、会话与记忆结构。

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

    # 2) memory_entries：删除旧角色与内容分类字段
    with op.batch_alter_table("memory_entries") as batch_op:
        batch_op.drop_column("agent_role")
        batch_op.drop_column("content_type")

    # 3) sessions：删除旧会话类型字段
    with op.batch_alter_table("sessions") as batch_op:
        batch_op.drop_column("kind")

    # 4) chat_messages：删除旧发送者名称、轮次与版本快照字段，并统一历史角色
    with op.batch_alter_table("chat_messages") as batch_op:
        batch_op.drop_column("agent_name")
        batch_op.drop_column("round_number")
        batch_op.drop_column("versions")
        batch_op.drop_column("thinking_versions")
    op.execute(
        sa.text(
            "UPDATE chat_messages SET role = 'assistant' "
            "WHERE role IS NULL OR role NOT IN ('user', 'assistant')"
        )
    )

    # 5) project_runs：统一成功状态命名
    op.execute(
        sa.text(
            "UPDATE project_runs SET status = 'completed' "
            "WHERE status IN ('converged', 'max_rounds_reached')"
        )
    )

    # 6) 旧 checkpoint 持久化表已不再使用，直接移除
    op.drop_table("agent_checkpoints")


def downgrade() -> None:
    op.create_table(
        "agent_checkpoints",
        sa.Column("id", sa.VARCHAR(length=36), nullable=False),
        sa.Column("session_id", sa.VARCHAR(length=36), nullable=False),
        sa.Column("run_id", sa.VARCHAR(length=36), nullable=True),
        sa.Column("step_index", sa.Integer(), nullable=False),
        sa.Column("agent_state", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["run_id"], ["project_runs.id"], name=op.f("checkpoints_run_id_fkey"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["session_id"], ["sessions.id"], name=op.f("checkpoints_session_id_fkey"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("checkpoints_pkey")),
    )
    op.create_index(
        op.f("ix_checkpoints_session_id"), "agent_checkpoints", ["session_id"], unique=False
    )

    with op.batch_alter_table("chat_messages") as batch_op:
        batch_op.add_column(
            sa.Column("agent_name", sa.String(length=64), server_default="Agent", nullable=False)
        )
        batch_op.add_column(
            sa.Column("round_number", sa.Integer(), server_default="1", nullable=False)
        )
        batch_op.add_column(sa.Column("versions", sa.Text(), nullable=True))
        batch_op.add_column(sa.Column("thinking_versions", sa.Text(), nullable=True))

    with op.batch_alter_table("sessions") as batch_op:
        batch_op.add_column(
            sa.Column("kind", sa.String(length=16), server_default="normal", nullable=False)
        )

    with op.batch_alter_table("memory_entries") as batch_op:
        batch_op.add_column(
            sa.Column("agent_role", sa.String(length=32), server_default="assistant", nullable=False)
        )
        batch_op.add_column(
            sa.Column("content_type", sa.String(length=32), server_default="content", nullable=False)
        )

    op.execute(sa.text("UPDATE project_runs SET status = 'converged' WHERE status = 'completed'"))
    with op.batch_alter_table("project_runs") as batch_op:
        batch_op.alter_column("answer", new_column_name="code")
        batch_op.add_column(sa.Column("pm_document", sa.Text(), server_default="", nullable=False))
        batch_op.add_column(sa.Column("review", sa.Text(), server_default="", nullable=False))
        batch_op.add_column(sa.Column("approved", sa.Boolean(), server_default="f", nullable=False))
