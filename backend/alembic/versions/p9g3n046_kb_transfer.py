"""知识库归档导出/导入任务、幂等键与可空向量列

Revision ID: p9g3n046
Revises: p9g3n045
Create Date: 2026-12-19
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "p9g3n046"
down_revision = "p9g3n045"
branch_labels = None
depends_on = None


def _has_table(name: str) -> bool:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        return bind.execute(sa.text(f"SELECT to_regclass('{name}')")).scalar() is not None
    return sa.inspect(bind).has_table(name)


def upgrade() -> None:
    op.add_column(
        "knowledge_items",
        sa.Column(
            "external_id",
            sa.String(length=200),
            nullable=True,
            comment="归档包幂等键 ragbase-export:<exportId>:<sourceItemId>",
        ),
    )
    op.add_column(
        "knowledge_items",
        sa.Column(
            "chunk_origin",
            sa.String(length=16),
            nullable=False,
            server_default="parsed",
            comment="parsed = 由原始文件解析；imported = 归档包恢复的人工分块",
        ),
    )
    op.create_index(
        "uq_knowledge_items_kb_external_id",
        "knowledge_items",
        ["knowledge_base_id", "external_id"],
        unique=True,
    )

    op.create_table(
        "kb_export_jobs",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("knowledge_base_id", sa.String(length=36), nullable=False),
        sa.Column("preset", sa.String(length=16), nullable=False, server_default="archive"),
        sa.Column("status", sa.String(length=16), nullable=False, server_default="queued"),
        sa.Column("options", sa.JSON(), nullable=True),
        sa.Column("progress", sa.JSON(), nullable=True),
        sa.Column("counts", sa.JSON(), nullable=True),
        sa.Column("artifact_path", sa.String(length=512), nullable=True),
        sa.Column("artifact_sha256", sa.String(length=64), nullable=True),
        sa.Column("artifact_size", sa.Integer(), nullable=True),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_kb_export_jobs_user_id", "kb_export_jobs", ["user_id"])
    op.create_index("ix_kb_export_jobs_knowledge_base_id", "kb_export_jobs", ["knowledge_base_id"])

    op.create_table(
        "kb_import_jobs",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("package_filename", sa.String(length=256), nullable=False, server_default="archive.zip"),
        sa.Column("package_path", sa.String(length=512), nullable=False),
        sa.Column("package_sha256", sa.String(length=64), nullable=True),
        sa.Column("package_size", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("status", sa.String(length=24), nullable=False, server_default="uploaded"),
        sa.Column("target_kb_id", sa.String(length=36), nullable=True),
        sa.Column("plan", sa.JSON(), nullable=True),
        sa.Column("options", sa.JSON(), nullable=True),
        sa.Column("progress", sa.JSON(), nullable=True),
        sa.Column("summary", sa.JSON(), nullable=True),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("errors_path", sa.String(length=512), nullable=True),
        sa.Column("retry_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_kb_import_jobs_user_id", "kb_import_jobs", ["user_id"])

    op.create_table(
        "kb_import_item_maps",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("job_id", sa.String(length=36), nullable=False),
        sa.Column("source_item_id", sa.String(length=128), nullable=False),
        sa.Column("target_item_id", sa.String(length=36), nullable=True),
        sa.Column("action", sa.String(length=16), nullable=False, server_default="pending"),
        sa.Column("status", sa.String(length=16), nullable=False, server_default="pending"),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("job_id", "source_item_id", name="uq_kb_import_item_map"),
    )
    op.create_index("ix_kb_import_item_maps_job_id", "kb_import_item_maps", ["job_id"])

    bind = op.get_bind()
    if bind.dialect.name == "postgresql" and _has_table("vector_chunks"):
        # 分块与向量解耦：恢复导入先写无向量分块，嵌入任务再按目标模型补齐。
        op.execute("ALTER TABLE vector_chunks ALTER COLUMN embedding DROP NOT NULL")
        op.execute("ALTER TABLE vector_chunks ADD COLUMN IF NOT EXISTS embedded_at TIMESTAMPTZ")


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql" and _has_table("vector_chunks"):
        op.execute("ALTER TABLE vector_chunks DROP COLUMN IF EXISTS embedded_at")
    op.drop_index("ix_kb_import_item_maps_job_id", table_name="kb_import_item_maps")
    op.drop_table("kb_import_item_maps")
    op.drop_index("ix_kb_import_jobs_user_id", table_name="kb_import_jobs")
    op.drop_table("kb_import_jobs")
    op.drop_index("ix_kb_export_jobs_knowledge_base_id", table_name="kb_export_jobs")
    op.drop_index("ix_kb_export_jobs_user_id", table_name="kb_export_jobs")
    op.drop_table("kb_export_jobs")
    op.drop_index("uq_knowledge_items_kb_external_id", table_name="knowledge_items")
    op.drop_column("knowledge_items", "chunk_origin")
    op.drop_column("knowledge_items", "external_id")
