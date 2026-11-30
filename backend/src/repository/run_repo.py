"""项目运行仓库——运行生命周期管理的 CRUD。"""

import json
from datetime import UTC, datetime
from uuid import uuid4

from core.infra.database import ProjectRun, SessionDB, get_session_factory
from sqlalchemy import desc, func, literal, select
from sqlalchemy.orm import aliased

from repository.session_repo import get_sessions


async def get_session_runs(session_id: str) -> list[ProjectRun]:
    """返回属于某会话的所有项目运行，按创建时间排序。"""
    factory = get_session_factory()
    async with factory() as session:
        stmt = (
            select(ProjectRun)
            .where(ProjectRun.session_id == session_id)
            .order_by(ProjectRun.created_at)
        )
        result = await session.execute(stmt)
        return list(result.scalars().all())


async def get_runs_by_session_ids(session_ids: list[str]) -> dict[str, list[ProjectRun]]:
    """批量加载多个会话 ID 的运行，以 session_id 为键。"""
    if not session_ids:
        return {}
    factory = get_session_factory()
    async with factory() as session:
        stmt = (
            select(ProjectRun)
            .where(ProjectRun.session_id.in_(session_ids))
            .order_by(ProjectRun.created_at)
        )
        result = await session.execute(stmt)
        runs = list(result.scalars().all())
        grouped: dict[str, list[ProjectRun]] = {}
        for run in runs:
            grouped.setdefault(run.session_id or "", []).append(run)
        return grouped


async def create_run(
    requirement: str,
    session_id: str | None = None,
    parent_run_id: str | None = None,
    requirement_versions: list[str] | None = None,
) -> str:
    """创建新的项目运行并返回其 ID。

    同时更新父会话的 updated_at 时间戳。
    ``parent_run_id`` 将“编辑后重新生成”链接到它所替代的运行；
    ``requirement_versions`` 承载用户消息的编辑历史链。
    """
    run_id = str(uuid4())
    run = ProjectRun(
        id=run_id,
        session_id=session_id,
        requirement=requirement,
        status="pending",
        parent_run_id=parent_run_id,
        requirement_versions=json.dumps(requirement_versions) if requirement_versions else None,
        created_at=datetime.now(UTC),
        updated_at=datetime.now(UTC),
    )
    factory = get_session_factory()
    async with factory() as session:
        session.add(run)
        await session.commit()
        if session_id:
            sess = await session.get(SessionDB, session_id)
            if sess:
                sess.updated_at = datetime.now(UTC)
                await session.commit()
    return run_id


async def update_run_status(run_id: str, status: str) -> None:
    """更新项目运行的 status 字段。运行不存在时不执行任何操作。"""
    factory = get_session_factory()
    async with factory() as session:
        run = await session.get(ProjectRun, run_id)
        if run:
            run.status = status
            run.updated_at = datetime.now(UTC)
            await session.commit()


async def update_run_result(
    run_id: str,
    pm_document: str,
    code: str,
    review: str,
    approved: bool,
    status: str,
) -> None:
    """持久化已完成运行的完整结果载荷。不存在时不执行任何操作。"""
    factory = get_session_factory()
    async with factory() as session:
        run = await session.get(ProjectRun, run_id)
        if run:
            run.pm_document = pm_document
            run.code = code
            run.review = review
            run.approved = approved
            run.status = status
            run.updated_at = datetime.now(UTC)
            await session.commit()


async def get_run(run_id: str) -> ProjectRun | None:
    """按主键 ID 获取单个项目运行。"""
    factory = get_session_factory()
    async with factory() as session:
        run = await session.get(ProjectRun, run_id)
        return run


async def get_run_for_user(run_id: str, user_id: str) -> ProjectRun | None:
    """仅当运行所属会话属于 user_id 时才获取，否则返回 None。"""
    factory = get_session_factory()
    async with factory() as session:
        run = await session.get(ProjectRun, run_id)
        if run is None or run.session_id is None:
            return None
        sess = await session.get(SessionDB, run.session_id)
        if sess is None or sess.user_id != user_id:
            return None
        return run


async def get_runs(limit: int = 20) -> list[ProjectRun]:
    """返回最近的项目运行，最多为给定的 limit 条。"""
    factory = get_session_factory()
    async with factory() as session:
        stmt = select(ProjectRun).order_by(desc(ProjectRun.created_at)).limit(limit)
        result = await session.execute(stmt)
        return list(result.scalars().all())


async def get_runs_for_user(user_id: str, limit: int = 20) -> list[ProjectRun]:
    """通过会话所有权列出用户的运行（project_runs 没有 user_id 列）。"""
    sessions = await get_sessions(user_id=user_id, limit=limit * 2)
    if not sessions:
        return []
    run_map = await get_runs_by_session_ids([s.id for s in sessions])
    runs = [run for rs in run_map.values() for run in rs]
    runs.sort(key=lambda r: r.created_at, reverse=True)
    return runs[:limit]


async def count_runs_by_parent(parent_run_id: str) -> int:
    """统计链接到给定父运行的子运行数量。"""
    factory = get_session_factory()
    async with factory() as session:
        result = await session.execute(
            select(func.count(ProjectRun.id)).where(ProjectRun.parent_run_id == parent_run_id)
        )
        return int(result.scalar_one() or 0)


async def get_run_ancestors(run_id: str) -> list[ProjectRun]:
    """通过 parent_run_id 返回该运行及其所有祖先，根最先。

    用一条递归 CTE 查询获取整条链，而非逐层调用 ``session.get``。
    深度设有上限，以防损坏数据中出现环（此前通过 seen 集合遍历来限制）。
    """
    factory = get_session_factory()
    async with factory() as session:
        parent = aliased(ProjectRun)
        chain = (
            select(ProjectRun.id, ProjectRun.parent_run_id, literal(0).label("depth"))
            .where(ProjectRun.id == run_id)
            .cte(name="run_chain", recursive=True)
        )
        chain = chain.union_all(
            select(parent.id, parent.parent_run_id, chain.c.depth + 1)
            .join(chain, parent.id == chain.c.parent_run_id)
            .where(chain.c.depth < 100)
        )
        result = await session.execute(
            select(ProjectRun)
            .join(chain, ProjectRun.id == chain.c.id)
            .order_by(desc(chain.c.depth))
        )
        return list(result.scalars().all())
