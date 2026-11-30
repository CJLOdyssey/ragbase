"""仓库共享辅助函数——所有者过滤与分页。"""

from typing import Any, cast

from sqlalchemy import Select
from sqlalchemy.orm import DeclarativeBase


def apply_owner_filter(
    stmt: Select[Any],
    model_class: type[DeclarativeBase],
    owner_id: str | None = None,
) -> Select[Any]:
    """当 RBAC 生效时，为 select 语句追加 ``owner_id`` 过滤条件。

    若 ``owner_id`` 为 ``None`` 或 ``"*"``，则不应用过滤（管理员视图）。

    用法::

        stmt = apply_owner_filter(select(SessionDB), SessionDB, owner_id=user_id)
    """
    if owner_id and owner_id != "*" and hasattr(model_class, "owner_id"):
        return stmt.where(cast(Any, model_class).owner_id == owner_id)
    return stmt
