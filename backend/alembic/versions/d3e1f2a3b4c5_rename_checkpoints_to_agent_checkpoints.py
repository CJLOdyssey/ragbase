"""将 checkpoints 重命名为 agent_checkpoints

避免与 LangGraph PostgresSaver 的表名冲突，后者也会创建一张
名为 ``checkpoints`` 的表。

Revision ID: d3e1f2a3b4c5
Revises: c848912454db
Create Date: 2026-06-30 07:35:00.000000

"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "d3e1f2a3b4c5"
down_revision: str | Sequence[str] | None = "c848912454db"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    conn = op.get_bind()
    inspector = __import__("sqlalchemy").inspect(conn)
    if "checkpoints" in inspector.get_table_names():
        op.rename_table("checkpoints", "agent_checkpoints")


def downgrade() -> None:
    conn = op.get_bind()
    inspector = __import__("sqlalchemy").inspect(conn)
    tables = inspector.get_table_names()
    # 恢复重命名前的布局：恰好一个 ``checkpoints`` 表。
    # 8347788032e5.downgrade 会恢复两个运行时产物（LangGraph 的
    # ``checkpoints`` 和旧的 ``agent_checkpoints``）；反向重命名
    # 只能保留其中一个——删除多余的重复项以避免冲突
    # （两者都由运行时管理，均非迁移链创建）。
    if "agent_checkpoints" not in tables:
        return
    if "checkpoints" in tables:
        op.drop_table("agent_checkpoints")
    else:
        op.rename_table("agent_checkpoints", "checkpoints")
