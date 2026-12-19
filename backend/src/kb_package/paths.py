"""归档导出/导入本地存储路径与过期清理。"""

from __future__ import annotations

import os
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from core.infra.logging_config import get_logger

logger = get_logger(__name__)


def upload_root() -> Path:
    return Path(
        os.environ.get("UPLOAD_DIR", str(Path(__file__).resolve().parents[1] / "uploads"))
    )


def export_dir() -> Path:
    path = upload_root() / "kb_exports"
    path.mkdir(parents=True, exist_ok=True)
    return path


def export_artifact_path(job_id: str) -> Path:
    return export_dir() / f"{job_id}.zip"


def import_upload_dir() -> Path:
    path = upload_root() / "kb_imports" / "uploads"
    path.mkdir(parents=True, exist_ok=True)
    return path


def import_error_dir() -> Path:
    path = upload_root() / "kb_imports" / "errors"
    path.mkdir(parents=True, exist_ok=True)
    return path


def import_package_path(job_id: str) -> Path:
    return import_upload_dir() / f"{job_id}.zip"


def import_errors_path(job_id: str) -> Path:
    return import_error_dir() / f"{job_id}.errors.jsonl"


def as_aware(value: datetime | str | None) -> datetime | None:
    if value is None:
        return None
    if isinstance(value, str):
        text = value.strip()
        if not text:
            return None
        if text.endswith("Z"):
            text = text[:-1] + "+00:00"
        value = datetime.fromisoformat(text)
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value


def is_expired(expires_at: datetime | None, now: datetime | None = None) -> bool:
    target = as_aware(expires_at)
    if target is None:
        return False
    return target <= (now or datetime.now(UTC))


async def cleanup_expired_transfer_jobs() -> dict[str, int]:
    """清理过期下载包、上传包与错误报告，并把对应任务置为 expired。"""
    from core.infra.database import (
        get_session_factory,
    )
    from orm import (
        KBExportJobDB,
        KBImportJobDB,
    )
    from repository.kb_transfer_jobs import update_export_job, update_import_job
    from sqlalchemy import select

    from kb_package.format import IMPORT_ACTIVE_STATUSES

    now = datetime.now(UTC)
    expired_exports = 0
    expired_imports = 0
    factory = get_session_factory()
    async with factory() as session:
        export_rows = (
            await session.execute(select(KBExportJobDB).where(KBExportJobDB.expires_at.isnot(None)))
        ).scalars().all()
        import_rows = (
            await session.execute(select(KBImportJobDB).where(KBImportJobDB.expires_at.isnot(None)))
        ).scalars().all()

    for row in export_rows:
        if row.status in {"ready", "failed", "cancelled"} and is_expired(row.expires_at, now):
            path = Path(row.artifact_path) if row.artifact_path else export_artifact_path(row.id)
            path.unlink(missing_ok=True)
            await update_export_job(
                row.id,
                status="expired",
                artifact_path=None,
                progress={"stage": "expired", "percentage": 100, "message": "导出文件已过期"},
            )
            expired_exports += 1
    for import_row in import_rows:
        if import_row.status in IMPORT_ACTIVE_STATUSES:
            continue
        if is_expired(import_row.expires_at, now):
            Path(import_row.package_path).unlink(missing_ok=True)
            if import_row.errors_path:
                Path(import_row.errors_path).unlink(missing_ok=True)
            await update_import_job(
                import_row.id,
                status="expired",
                progress={"stage": "expired", "percentage": 100, "message": "导入任务已过期"},
            )
            expired_imports += 1
    if expired_exports or expired_imports:
        logger.info(
            "kb transfer cleanup | exports=%d | imports=%d", expired_exports, expired_imports
        )
    return {"exports": expired_exports, "imports": expired_imports}


def run_cleanup_transfer_jobs() -> dict[str, Any]:
    import asyncio

    return asyncio.run(cleanup_expired_transfer_jobs())
