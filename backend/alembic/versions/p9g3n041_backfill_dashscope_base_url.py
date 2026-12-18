"""p9g3n041：为缺少接入地址的 DashScope 密钥回填 OpenAI 兼容端点。

Revision ID: p9g3n041
Revises: p9g3n040
Create Date: 2026-12-18

迁移范围：
- 嵌入/对话请求已统一为 OpenAI 兼容协议，不再隐式回退 DashScope 原生协议。
  历史上 provider='dashscope' 且 base_url 为空的密钥回填为百炼兼容模式地址
  https://dashscope.aliyuncs.com/compatible-mode/v1。
- 其余空 base_url 无法判断端点，保持原样，使用时由提供方报配置错误提示用户补填。

downgrade：不回滚（无法区分哪些是本次回填的），保留回填后的地址不影响功能。
"""

import sqlalchemy as sa
from alembic import op

revision = "p9g3n041"
down_revision = "p9g3n040"
branch_labels = None
depends_on = None

_DASHSCOPE_COMPATIBLE_URL = "https://dashscope.aliyuncs.com/compatible-mode/v1"


def upgrade() -> None:
    bind = op.get_bind()
    if not sa.inspect(bind).has_table("user_api_keys"):
        return
    op.execute(
        sa.text(
            "UPDATE user_api_keys SET base_url = :url "
            "WHERE provider = 'dashscope' AND (base_url IS NULL OR TRIM(base_url) = '')"
        ).bindparams(url=_DASHSCOPE_COMPATIBLE_URL)
    )


def downgrade() -> None:
    # 数据回填不可逆，无需回滚
    pass
