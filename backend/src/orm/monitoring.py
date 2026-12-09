"""质量监控用户级配置（阈值校准）。

单独成表的原因：阈值是“用户对自身业务的质量承诺”，
与只追加的检索/反馈日志解耦；修改阈值不会重写历史日志，
只会改变健康分、告警与图表阈值线的计算口径。
"""

from datetime import UTC, datetime
from uuid import uuid4

from core.base import Base
from sqlalchemy import DateTime, Float, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

__all__ = ["MonitoringSettingsDB"]


def _utcnow() -> datetime:
    """显式返回 UTC 时间，避免容器时区影响阈值更新时间。"""
    return datetime.now(UTC)


class MonitoringSettingsDB(Base):
    """每个用户一条质量阈值配置；缺失行时回落到代码默认值。"""

    __tablename__ = "monitoring_settings"

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid4())
    )
    user_id: Mapped[str] = mapped_column(
        String(128), nullable=False, unique=True, index=True
    )
    max_empty_recall_pct: Mapped[float] = mapped_column(
        Float, nullable=False, default=15.0, server_default="15"
    )
    max_p95_latency_ms: Mapped[int] = mapped_column(
        Integer, nullable=False, default=8000, server_default="8000"
    )
    min_good_ratio: Mapped[float] = mapped_column(
        Float, nullable=False, default=0.6, server_default="0.6"
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=_utcnow,
        onupdate=_utcnow,
        nullable=False,
    )
