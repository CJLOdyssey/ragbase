"""p9g3n036：质量监控阈值配置表。

Revision ID: p9g3n036
Revises: p9g3n035
Create Date: 2026-12-08

迁移范围：
- monitoring_settings：按用户保存空召回率上限、P95 延迟 SLO 与最低好评率；
  缺失行时服务端回落到默认阈值（15% / 8000ms / 60%）。
- 阈值只影响健康分、告警与图表阈值线，不重写只追加的检索/反馈日志。
"""

import sqlalchemy as sa
from alembic import op

revision = "p9g3n036"
down_revision = "p9g3n035"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "monitoring_settings",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=128), nullable=False),
        sa.Column(
            "max_empty_recall_pct",
            sa.Float(),
            nullable=False,
            server_default="15",
        ),
        sa.Column(
            "max_p95_latency_ms",
            sa.Integer(),
            nullable=False,
            server_default="8000",
        ),
        sa.Column(
            "min_good_ratio",
            sa.Float(),
            nullable=False,
            server_default="0.6",
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id"),
    )
    op.create_index(
        "ix_monitoring_settings_user_id",
        "monitoring_settings",
        ["user_id"],
        unique=True,
    )


def downgrade() -> None:
    op.drop_index(
        "ix_monitoring_settings_user_id", table_name="monitoring_settings"
    )
    op.drop_table("monitoring_settings")
