"""版本仓库——管理业务实体的版本快照。

遵循功能内聚：所有方法都服务于管理版本快照这一单一职责，
不了解业务实体的类型。

用法::

    from repository.versions import create_version, list_versions

    v = await create_version(session, "prompt", prompt_id, {"content": "..."}, "user-1")
    history = await list_versions(session, "prompt", prompt_id)  # newest first
"""

from typing import Any
from uuid import uuid4

from core.infra.database import VersionDB
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

# Distinct writers (multi-instance) may compute the same max+1 concurrently;
# the ux_versions_resource_version unique index turns the race into an
# IntegrityError. A handful of retries is ample: the window is one flush.
_MAX_NUMBERING_RETRIES = 3


async def create_version(
    session: AsyncSession,
    resource_type: str,
    resource_id: str,
    snapshot: dict[str, Any],
    created_by: str | None = None,
) -> dict[str, Any]:
    """创建新的版本快照。返回创建的版本字典。

    版本号按 ``max(version_num) + 1`` 计算，并由唯一索引保护；发生并发写入
    冲突时，在 SAVEPOINT 内重试插入，从而保持调用方外层事务完好。
    """
    attempt = 0
    while True:
        attempt += 1
        result = await session.execute(
            select(VersionDB.version_num)
            .where(
                VersionDB.resource_type == resource_type,
                VersionDB.resource_id == resource_id,
            )
            .order_by(VersionDB.version_num.desc())
            .limit(1)
        )
        last_num = result.scalar_one_or_none() or 0

        v = VersionDB(
            id=str(uuid4()),
            resource_type=resource_type,
            resource_id=resource_id,
            version_num=last_num + 1,
            snapshot=snapshot,
            created_by=created_by,
        )
        try:
            async with session.begin_nested():
                session.add(v)
                await session.flush()
        except IntegrityError:
            if attempt >= _MAX_NUMBERING_RETRIES:
                raise
            # 另一个写入者在 SELECT 与 INSERT 之间占用了该编号；
            # savepoint 回滚已丢弃未持久化的行——
            # 回到循环重新计算 max(version_num)。
            continue
        return {
            "id": v.id,
            "resource_type": v.resource_type,
            "resource_id": v.resource_id,
            "version_num": v.version_num,
            "snapshot": v.snapshot,
            "created_by": v.created_by,
            "created_at": v.created_at.isoformat(),
        }


async def list_versions(
    session: AsyncSession,
    resource_type: str,
    resource_id: str,
    limit: int = 50,
    offset: int = 0,
    cursor: str | None = None,
) -> list[dict[str, Any]]:
    """列出某资源的版本，最新的在前。

    ``cursor`` 为上一页最后一条的 version id；提供时按 created_at+id
    做 keyset 分页（游标稳定、不受新增行影响）。不提供时保留 offset
    行为以兼容既有调用方。
    """
    stmt = select(VersionDB).where(
        VersionDB.resource_type == resource_type,
        VersionDB.resource_id == resource_id,
    )
    if cursor:
        # 游标页：先取出游标行的排序键，再按下界过滤。
        cursor_row = (
            await session.execute(
                select(VersionDB.created_at, VersionDB.version_num).where(
                    VersionDB.id == cursor
                )
            )
        ).one_or_none()
        if cursor_row is not None:
            created_at, version_num = cursor_row
            stmt = stmt.where(
                (VersionDB.created_at < created_at)
                | (
                    (VersionDB.created_at == created_at)
                    & (VersionDB.version_num < version_num)
                )
            )
    result = await session.execute(
        stmt.order_by(VersionDB.created_at.desc(), VersionDB.version_num.desc()).limit(limit)
        if cursor
        else stmt.order_by(VersionDB.version_num.desc()).offset(offset).limit(limit)
    )
    return [
        {
            "id": v.id,
            "version_num": v.version_num,
            "snapshot": v.snapshot,
            "created_by": v.created_by,
            "created_at": v.created_at.isoformat(),
        }
        for v in result.scalars().all()
    ]


async def get_version(session: AsyncSession, version_id: str) -> dict[str, Any] | None:
    """根据 ID 获取单个版本。"""
    result = await session.execute(
        select(VersionDB).where(VersionDB.id == version_id)
    )
    v = result.scalar_one_or_none()
    if not v:
        return None
    return {
        "id": v.id,
        "resource_type": v.resource_type,
        "resource_id": v.resource_id,
        "version_num": v.version_num,
        "snapshot": v.snapshot,
        "created_by": v.created_by,
        "created_at": v.created_at.isoformat(),
    }
