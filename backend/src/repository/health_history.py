"""持久化的健康分快照（每小时 Celery beat）+ 历史读取。

快照将分数趋势与仪表盘轮询解耦：beat 任务每小时采样一次每个活跃用户的
24 小时错误预算分，监控页面回读一个有上限的升序序列。
"""

import json
from collections.abc import Mapping, Sequence
from datetime import UTC, datetime, timedelta
from typing import Any, cast

from core.infra.database import get_session_factory
from orm import HealthScoreSnapshotDB
from sqlalchemy import CursorResult, delete, select


async def record_health_snapshot(
    user_id: str,
    score: int | None,
    factors: Sequence[Mapping[str, Any]],
    window_hours: int = 24,
) -> str:
    """插入一条快照记录；返回其 id。"""
    factory = get_session_factory()
    async with factory() as session:
        row = HealthScoreSnapshotDB(
            user_id=user_id,
            score=score,
            factors=json.dumps(factors, ensure_ascii=False),
            window_hours=window_hours,
        )
        session.add(row)
        await session.commit()
        return row.id


async def list_health_snapshots(user_id: str, hours: int = 168) -> list[dict[str, Any]]:
    """最近 ``hours`` 小时的升序快照序列（0 = 全部）。"""
    factory = get_session_factory()
    async with factory() as session:
        conds = [HealthScoreSnapshotDB.user_id == user_id]
        if hours > 0:
            conds.append(
                HealthScoreSnapshotDB.created_at
                >= datetime.now(UTC) - timedelta(hours=hours)
            )
        rows = (
            await session.execute(
                select(
                    HealthScoreSnapshotDB.created_at,
                    HealthScoreSnapshotDB.score,
                    HealthScoreSnapshotDB.factors,
                )
                .where(*conds)
                .order_by(HealthScoreSnapshotDB.created_at.asc())
            )
        ).all()
    return [
        {
            "ts": r.created_at.isoformat() if r.created_at else None,
            "score": r.score,
            "factors": json.loads(r.factors) if r.factors else None,
        }
        for r in rows
    ]


async def prune_health_snapshots(keep_days: int = 90) -> int:
    """删除早于 ``keep_days`` 的快照；返回被移除的行数。"""
    cutoff = datetime.now(UTC) - timedelta(days=keep_days)
    factory = get_session_factory()
    async with factory() as session:
        result = cast(
            CursorResult[Any],
            await session.execute(
                delete(HealthScoreSnapshotDB).where(
                    HealthScoreSnapshotDB.created_at < cutoff
                )
            ),
        )
        await session.commit()
        return int(result.rowcount or 0)
