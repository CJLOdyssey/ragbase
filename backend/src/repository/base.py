"""简单实体仓库的通用 CRUD 基类。

子类声明 ``model``（以及可选的 ``default_order``/``to_dict``）：

.. code-block:: python

    class PromptRepository(BaseRepository[PromptDB]):
        model = PromptDB
        default_order = desc(PromptDB.updated_at)

        @staticmethod
        def to_dict(obj: PromptDB) -> dict[str, Any]:
            ...
"""

from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any, ClassVar, Generic, TypeVar

from core.infra.database import get_session_factory
from sqlalchemy import ColumnElement, OrderByList, UnaryExpression, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import DeclarativeBase

ModelT = TypeVar("ModelT", bound=DeclarativeBase)


class BaseRepository(Generic[ModelT]):

    model: ClassVar[type[ModelT]]
    default_order: ClassVar[ColumnElement[Any] | UnaryExpression[Any] | OrderByList | None] = None
    session_factory: ClassVar[
        Callable[[], async_sessionmaker[AsyncSession]]
    ] = staticmethod(get_session_factory)

    @classmethod
    def _session_cm(cls) -> AsyncSession:
        return cls.session_factory()()

    @classmethod
    async def get_one(cls, entity_id: str) -> ModelT | None:
        """按主键获取单个实体。"""
        async with cls._session_cm() as session:
            return await session.get(cls.model, entity_id)

    @classmethod
    async def get_all(cls) -> list[ModelT]:
        """获取所有实体；若设置了 ``default_order`` 则按其排序。"""
        async with cls._session_cm() as session:
            stmt = select(cls.model)
            if cls.default_order is not None:
                stmt = stmt.order_by(cls.default_order)
            result = await session.execute(stmt)
            return list(result.scalars().all())

    @classmethod
    async def get_all_as_dicts(cls) -> list[dict[str, Any]]:
        """获取所有实体并以字典形式返回。"""
        async with cls._session_cm() as session:
            stmt = select(cls.model)
            if cls.default_order is not None:
                stmt = stmt.order_by(cls.default_order)
            result = await session.execute(stmt)
            return [cls.to_dict(obj) for obj in result.scalars().all()]

    @classmethod
    async def create_one(cls, data: dict[str, Any]) -> ModelT:
        """根据给定的数据字典插入新实体。"""
        async with cls._session_cm() as session:
            obj = cls.model(**data)
            session.add(obj)
            await session.commit()
            await session.refresh(obj)
            return obj

    @classmethod
    async def update_one(cls, entity_id: str, data: dict[str, Any]) -> ModelT | None:
        """用 *data* 更新现有实体的字段（跳过 None 值）。"""
        async with cls._session_cm() as session:
            obj = await session.get(cls.model, entity_id)
            if not obj:
                return None
            for k, v in data.items():
                if v is not None and hasattr(obj, k):
                    setattr(obj, k, v)
            if hasattr(obj, "updated_at"):
                obj.updated_at = datetime.now(UTC)
            await session.commit()
            await session.refresh(obj)
            return obj

    @classmethod
    async def delete_one(cls, entity_id: str) -> bool:
        """按 ID 删除实体。删除成功返回 True，未找到返回 False。"""
        async with cls._session_cm() as session:
            obj = await session.get(cls.model, entity_id)
            if not obj:
                return False
            await session.delete(obj)
            await session.commit()
            return True

    @staticmethod
    def to_dict(obj: ModelT) -> dict[str, Any]:
        """将模型实例序列化为字典。必须被重写。"""
        raise NotImplementedError
