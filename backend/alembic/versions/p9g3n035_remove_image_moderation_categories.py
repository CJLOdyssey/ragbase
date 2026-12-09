"""p9g3n035：清理 image / moderation 模型类别。

Revision ID: p9g3n035
Revises: p9g3n034
Create Date: 2026-12-08

迁移范围：
- 从 user_api_keys.models 中移除 model_types 标记为 image/moderation 的模型；
- 从 model_types 中删除对应键；
- 从 capabilities 中删除 image/moderation。
- 名称启发式无法可靠识别历史 image 模型的记录不做猜测，保留原数据。
"""

import sqlalchemy as sa
from alembic import op

revision = "p9g3n035"
down_revision = "p9g3n034"
branch_labels = None
depends_on = None

_REMOVED_TYPES = {"image", "moderation"}


def upgrade() -> None:
    bind = op.get_bind()
    keys = sa.table(
        "user_api_keys",
        sa.column("id", sa.String),
        sa.column("models", sa.Text),
        sa.column("model_types", sa.JSON),
        sa.column("capabilities", sa.JSON),
    )

    rows = bind.execute(sa.select(keys)).mappings().all()
    for row in rows:
        model_types = dict(row["model_types"] or {})
        models = [item.strip() for item in (row["models"] or "").split(",") if item.strip()]
        removed = {model for model in models if model_types.get(model) in _REMOVED_TYPES}
        capabilities = list(row["capabilities"] or [])
        removed_caps = [cap for cap in capabilities if cap in _REMOVED_TYPES]

        if not removed and not removed_caps:
            continue

        kept_models = [model for model in models if model not in removed]
        kept_types = {
            model: model_type
            for model, model_type in model_types.items()
            if model_type not in _REMOVED_TYPES
        }
        kept_caps = [cap for cap in capabilities if cap not in _REMOVED_TYPES]
        bind.execute(
            sa.update(keys)
            .where(keys.c.id == row["id"])
            .values(
                models=",".join(kept_models),
                model_types=kept_types or None,
                capabilities=kept_caps,
            )
        )


def downgrade() -> None:
    """没有可靠方式恢复已删除的模型类别，降级不做数据回填。"""
    pass
