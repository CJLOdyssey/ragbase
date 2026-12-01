"""为 user_api_keys 添加 model_types（JSONB 映射：模型名 -> 能力）。

可选的模型级类型覆盖，可在拉取模型时捕获（provider
sub_type），或在密钥表单中手动设置。NULL 表示回退到
/api/models 中的名称启发式判断。
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "p9g3n007"
down_revision = "p9g3n006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "user_api_keys",
        sa.Column(
            "model_types",
            postgresql.JSONB().with_variant(sa.JSON(), "sqlite"),
            nullable=True,
        ),
    )


def downgrade() -> None:
    op.drop_column("user_api_keys", "model_types")
