"""质量监控阈值配置的读写（用户级）。

阈值是健康分与告警的共同锚点：检索维度用空召回率上限，
延迟维度用 P95 SLO，满意度维度用最低好评率。
没有配置行时返回代码默认值，保证旧用户无需迁移即可使用。
"""

from datetime import UTC, datetime
from typing import Any

from core.infra.database import get_session_factory
from orm import MonitoringSettingsDB
from sqlalchemy import select

DEFAULT_THRESHOLDS: dict[str, Any] = {
    "max_empty_recall_pct": 15.0,
    "max_p95_latency_ms": 8000,
    "min_good_ratio": 0.6,
}


def _normalize(row: MonitoringSettingsDB | None) -> dict[str, Any]:
    if row is None:
        return dict(DEFAULT_THRESHOLDS)
    return {
        "max_empty_recall_pct": float(row.max_empty_recall_pct),
        "max_p95_latency_ms": int(row.max_p95_latency_ms),
        "min_good_ratio": float(row.min_good_ratio),
    }


async def get_thresholds(user_id: str) -> dict[str, Any]:
    """读取用户阈值；无配置行时返回默认值（不落库）。"""
    factory = get_session_factory()
    async with factory() as session:
        row = (
            await session.execute(
                select(MonitoringSettingsDB).where(
                    MonitoringSettingsDB.user_id == user_id
                )
            )
        ).scalar_one_or_none()
    return _normalize(row)


async def resolve_thresholds(
    user_id: str,
    *,
    max_empty_recall_pct: float | None = None,
    max_p95_latency_ms: int | None = None,
    min_good_ratio: float | None = None,
) -> dict[str, Any]:
    """显式参数优先，其次用户配置，最后系统默认。"""
    stored = await get_thresholds(user_id)
    return {
        "max_empty_recall_pct": (
            max_empty_recall_pct
            if max_empty_recall_pct is not None
            else stored["max_empty_recall_pct"]
        ),
        "max_p95_latency_ms": (
            max_p95_latency_ms
            if max_p95_latency_ms is not None
            else stored["max_p95_latency_ms"]
        ),
        "min_good_ratio": (
            min_good_ratio
            if min_good_ratio is not None
            else stored["min_good_ratio"]
        ),
    }


async def save_thresholds(
    user_id: str,
    *,
    max_empty_recall_pct: float,
    max_p95_latency_ms: int,
    min_good_ratio: float,
) -> dict[str, Any]:
    """写入或更新用户阈值，返回落库后的完整配置。"""
    factory = get_session_factory()
    async with factory() as session:
        row = (
            await session.execute(
                select(MonitoringSettingsDB).where(
                    MonitoringSettingsDB.user_id == user_id
                )
            )
        ).scalar_one_or_none()
        now = datetime.now(UTC)
        if row is None:
            row = MonitoringSettingsDB(
                user_id=user_id,
                max_empty_recall_pct=max_empty_recall_pct,
                max_p95_latency_ms=max_p95_latency_ms,
                min_good_ratio=min_good_ratio,
                updated_at=now,
            )
            session.add(row)
        else:
            row.max_empty_recall_pct = max_empty_recall_pct
            row.max_p95_latency_ms = max_p95_latency_ms
            row.min_good_ratio = min_good_ratio
            row.updated_at = now
        await session.commit()
        await session.refresh(row)
    return _normalize(row)
