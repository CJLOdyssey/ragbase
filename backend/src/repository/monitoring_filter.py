"""质量监控的视角过滤器：本人/全站 + 知识库维度。

设计取舍：
- 检索日志与会话通过 ``session_id`` 关联；会话绑定知识库
  （``sessions.knowledge_base_ids``），因此“知识库维度”是一种
  事后归因——按检索发生时该会话绑定的知识库归类，而不是当前
  知识条目的归属（后者会随时间漂移，无法复现历史口径）。
- 兼容 PostgreSQL JSONB 与测试用 SQLite：知识库 ID 的成员判断放在
  Python 侧完成，避免依赖方言相关的 JSON 查询函数。
"""

import json
from dataclasses import dataclass
from typing import Any

from core.infra.database import get_session_factory
from orm import ProjectRun, SessionDB
from sqlalchemy import select


@dataclass(frozen=True)
class MonitoringFilter:
    """已解析的查询范围；``None`` 字段表示不施加该维度过滤。"""

    user_id: str | None
    """None = 全站（管理员视角）；否则仅该用户。"""
    session_ids: tuple[str, ...] | None = None
    """None = 不按知识库过滤；空元组 = 知识库下暂无可匹配会话。"""
    run_ids: tuple[str, ...] | None = None
    """由会话反查出的 run 集合，供反馈类指标使用。"""


def _contains_kb(raw: Any, knowledge_base_id: str) -> bool:
    """``knowledge_base_ids`` 可能是 list（JSON/JSONB）或 JSON 字符串。"""
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except (json.JSONDecodeError, TypeError):
            return False
    return isinstance(raw, list) and knowledge_base_id in raw


async def build_monitoring_filter(
    user_id: str,
    *,
    all_users: bool = False,
    knowledge_base_id: str | None = None,
) -> MonitoringFilter:
    """把 HTTP 查询参数解析成 repository 可消费的过滤对象。

    ``all_users`` 只在路由层完成管理员校验后才会为 True。
    """
    scope_user = None if all_users else user_id
    if not knowledge_base_id:
        return MonitoringFilter(scope_user)

    factory = get_session_factory()
    async with factory() as session:
        stmt = select(SessionDB.id, SessionDB.knowledge_base_ids)
        if scope_user is not None:
            stmt = stmt.where(SessionDB.user_id == scope_user)
        rows = (await session.execute(stmt)).all()
        session_ids = tuple(
            str(session_id)
            for session_id, kb_ids in rows
            if _contains_kb(kb_ids, knowledge_base_id)
        )
        if not session_ids:
            return MonitoringFilter(scope_user, (), ())

        run_rows = (
            await session.execute(
                select(ProjectRun.id).where(
                    ProjectRun.session_id.in_(session_ids)
                )
            )
        ).scalars()
        run_ids = tuple(str(run_id) for run_id in run_rows)

    return MonitoringFilter(scope_user, session_ids, run_ids)
