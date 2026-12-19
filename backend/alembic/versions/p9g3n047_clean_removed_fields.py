"""清理不再使用的字段与表，统一消息、运行、会话与记忆结构。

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
    # 1) project_runs：删除冗余产物字段，回答快照 code -> answer
    with op.batch_alter_table("project_runs") as batch_op:
        batch_op.drop_column("pm_document")
        batch_op.drop_column("review")
        batch_op.drop_column("approved")
        batch_op.alter_column("code", new_column_name="answer")

    # 2) memory_entries：删除角色与内容分类字段
    with op.batch_alter_table("memory_entries") as batch_op:
        batch_op.drop_column("agent_role")
        batch_op.drop_column("content_type")

    # 3) sessions：删除会话类型字段
    with op.batch_alter_table("sessions") as batch_op:
        batch_op.drop_column("kind")

    # 4) chat_messages：删除发送者名称、轮次与版本快照字段，并统一历史角色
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

    # 6) checkpoint 持久化表已不再使用，直接移除
    op.drop_table("agent_checkpoints")

    # 7) 通用版本快照表与提示词表已无调用方，直接移除
    op.drop_table("versions")
    op.drop_table("prompts")

    # 8) 第三方登录与未接线计费统计字段清理
    with op.batch_alter_table("users") as batch_op:
        batch_op.drop_column("auth_provider")
        batch_op.drop_column("auth_provider_id")
    with op.batch_alter_table("refresh_tokens") as batch_op:
        batch_op.drop_column("replaced_by_token_hash")
    with op.batch_alter_table("key_usage_logs") as batch_op:
        batch_op.drop_column("cost_estimate_usd")


def downgrade() -> None:
    with op.batch_alter_table("key_usage_logs") as batch_op:
        batch_op.add_column(sa.Column("cost_estimate_usd", sa.Float(), server_default="0", nullable=False))
    with op.batch_alter_table("refresh_tokens") as batch_op:
        batch_op.add_column(sa.Column("replaced_by_token_hash", sa.String(length=64), nullable=True))
    with op.batch_alter_table("users") as batch_op:
        batch_op.add_column(sa.Column("auth_provider", sa.String(length=16), server_default="email", nullable=False))
        batch_op.add_column(sa.Column("auth_provider_id", sa.String(length=255), nullable=True))

    op.create_table(
        "prompts",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("name", sa.String(length=64), nullable=False),
        sa.Column("category", sa.String(length=32), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("model", sa.String(length=64), nullable=True),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("version", sa.String(length=16), nullable=False),
        sa.Column("owner_id", sa.String(length=36), nullable=True),
        sa.Column("description", sa.Text(), server_default="", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )

    op.create_table(
        "versions",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("resource_type", sa.String(length=32), nullable=False),
        sa.Column("resource_id", sa.String(length=36), nullable=False),
        sa.Column("version_num", sa.Integer(), nullable=False),
        sa.Column("snapshot", sa.JSON(), nullable=False),
        sa.Column("created_by", sa.String(length=36), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_versions_resource_type", "versions", ["resource_type"])
    op.create_index("ix_versions_resource_id", "versions", ["resource_id"])
    op.create_index("ix_versions_resource", "versions", ["resource_type", "resource_id"])
    op.create_index(
        "ux_versions_resource_version",
        "versions",
        ["resource_type", "resource_id", "version_num"],
        unique=True,
    )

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
