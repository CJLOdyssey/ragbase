"""每小时健康分快照 —— Celery beat 入口（错误预算模型）。

采样所有近期有检索/反馈活动的用户，
通过 ``services.health_score`` 计算 24 小时综合分数，
并为每个用户持久化一行数据，使监控页面能够渲染
不依赖仪表盘轮询的分数趋势。每次运行都会清理旧数据行。
单用户故障被隔离（失败放行），某一脏数据不会影响其他用户。
"""

import asyncio
from datetime import UTC, datetime, timedelta
from typing import Any

from core.infra.logging_config import get_logger

logger = get_logger(__name__)


async def _health_snapshot() -> dict[str, int]:
    from core.infra.database import get_session_factory
    from orm import FeedbackLog, RetrievalLogDB
    from repository.health_history import (
        prune_health_snapshots,
        record_health_snapshot,
    )
    from repository.monitoring import feedback_summary, retrieval_summary
    from repository.monitoring_settings import get_thresholds
    from services.health_score import compute_health_score
    from sqlalchemy import distinct, select

    cutoff = datetime.now(UTC) - timedelta(hours=24)
    factory = get_session_factory()
    async with factory() as session:
        retrieval_users = (
            await session.execute(
                select(distinct(RetrievalLogDB.user_id)).where(
                    RetrievalLogDB.created_at >= cutoff
                )
            )
        ).scalars()
        feedback_users = (
            await session.execute(
                select(distinct(FeedbackLog.user_id)).where(
                    FeedbackLog.created_at >= cutoff
                )
            )
        ).scalars()
        users = sorted({*retrieval_users, *feedback_users})

    snapped = 0
    failed = 0
    for user_id in users:
        try:
            thresholds = await get_thresholds(user_id)
            retrieval = await retrieval_summary(
                user_id, 24, latency_slo_ms=thresholds["max_p95_latency_ms"]
            )
            feedback = await feedback_summary(user_id, 24)
            health = compute_health_score(
                retrieval,
                feedback,
                max_empty_recall_pct=thresholds["max_empty_recall_pct"],
                min_good_ratio=thresholds["min_good_ratio"],
            )
            await record_health_snapshot(
                user_id, health["score"], health["factors"], window_hours=24
            )
            snapped += 1
        except Exception:
            # 失败放行：一个用户的数据问题不能阻断其余用户的快照。
            failed += 1
            logger.warning("health snapshot failed for %s", user_id, exc_info=True)

    pruned = await prune_health_snapshots()
    return {
        "users": len(users),
        "snapshots": snapped,
        "failed": failed,
        "pruned": pruned,
    }


def run_health_snapshot() -> dict[str, Any]:
    """Celery 任务包装器的同步入口点。"""
    return asyncio.run(_health_snapshot())
