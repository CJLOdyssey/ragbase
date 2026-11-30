"""所有 ORM 模型的 SQLAlchemy 声明式基类。"""

from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    """ORM 模型的共享基类 —— 所有模型注册到同一个 metadata 注册表。

    这样 ``create_all``/Alembic 才能通过单一的 ``Base.metadata`` 看到完整 schema。
    """
