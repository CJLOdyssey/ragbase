"""Alembic 环境配置——支持异步，并为 SQLite 提供同步回退。

开发（默认）：使用同步 SQLite，这样 ``alembic upgrade head`` 可立即运行。
生产（postgres）：将 ``DATABASE_URL`` 设置为 **同步** 的 postgres URL（psycopg2），
以避免异步引擎开销：

    DATABASE_URL=postgresql+psycopg2://user:pass@host/db alembic upgrade head

如果必须使用 asyncpg，请切换到 ``run_async()``（见下方注释代码块）。
"""

import os
import re
from logging.config import fileConfig

import orm  # noqa: F401  # 导入以注册全部 ORM 表
from alembic import context
from core.base import Base as ProjectBase
from sqlalchemy import create_engine, pool

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

# ── 接入项目 ORM 元数据 ──────────────────────────────────────
target_metadata = ProjectBase.metadata

# ── Resolve DB URL ───────────────────────────────────────────────────────────
# 若用户设置了 DATABASE_URL，则优先使用。
# 否则回退到兼容同步驱动的 SQLite URL（开发默认值）。
raw_url = config.get_main_option("sqlalchemy.url", "")
env_url = os.environ.get("DATABASE_URL", "")

# 若 ini 模板变量未展开，则使用环境变量或开发默认值
resolved_url = env_url or "sqlite:///./dev.db" if "${" in raw_url else raw_url

# 去掉异步驱动前缀，便于同步引擎处理
_sync_url = re.sub(
    r"\+asyncpg$",
    "+psycopg2",
    re.sub(r"^postgresql\+asyncpg://", "postgresql+psycopg2://", resolved_url),
)


def run_migrations_offline() -> None:
    context.configure(
        url=resolved_url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    connectable = create_engine(_sync_url, poolclass=pool.NullPool)
    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
        )
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
