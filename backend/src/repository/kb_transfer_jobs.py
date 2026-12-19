"""知识库归档导出/导入任务与映射仓储。"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from core.infra.database import (
    KBExportJobDB,
    KBImportItemMapDB,
    KBImportJobDB,
    KnowledgeItemDB,
    get_session_factory,
)
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

_EXPORT_FIELDS = {
    "status",
    "progress",
    "counts",
    "artifact_path",
    "artifact_sha256",
    "artifact_size",
    "error",
    "started_at",
    "completed_at",
    "expires_at",
}
_IMPORT_FIELDS = {
    "status",
    "target_kb_id",
    "plan",
    "options",
    "progress",
    "summary",
    "error",
    "errors_path",
    "retry_count",
    "started_at",
    "completed_at",
    "expires_at",
}
# 终态保持原样，避免后台 worker 在取消/过期之后又写回 running。
_TERMINAL_EXPORT = {"ready", "failed", "cancelled", "expired", "deleted"}
_TERMINAL_IMPORT = {"completed", "partial_failed", "failed", "cancelled", "expired"}


def _iso(value: datetime | None) -> str | None:
    return value.isoformat() if value is not None else None


def export_job_to_dict(job: KBExportJobDB) -> dict[str, Any]:
    return {
        "id": job.id,
        "userId": job.user_id,
        "knowledgeBaseId": job.knowledge_base_id,
        "preset": job.preset,
        "status": job.status,
        "options": job.options or {},
        "progress": job.progress or {"stage": job.status, "percentage": 0, "message": ""},
        "counts": job.counts or {},
        "artifactSha256": job.artifact_sha256,
        "artifactSize": job.artifact_size,
        "hasArtifact": bool(job.artifact_path) and job.status == "ready",
        "error": job.error,
        "createdAt": _iso(job.created_at),
        "startedAt": _iso(job.started_at),
        "completedAt": _iso(job.completed_at),
        "expiresAt": _iso(job.expires_at),
        "updatedAt": _iso(job.updated_at),
    }


def import_job_to_dict(job: KBImportJobDB) -> dict[str, Any]:
    return {
        "id": job.id,
        "userId": job.user_id,
        "filename": job.package_filename,
        "packageSha256": job.package_sha256,
        "packageSize": job.package_size,
        "status": job.status,
        "targetKbId": job.target_kb_id,
        "plan": job.plan or {},
        "options": job.options or {},
        "progress": job.progress or {"stage": job.status, "percentage": 0, "message": ""},
        "summary": job.summary or {},
        "error": job.error,
        "hasErrorReport": bool(job.errors_path) and job.status in {"partial_failed", "failed"},
        "retryCount": job.retry_count,
        "createdAt": _iso(job.created_at),
        "startedAt": _iso(job.started_at),
        "completedAt": _iso(job.completed_at),
        "expiresAt": _iso(job.expires_at),
        "updatedAt": _iso(job.updated_at),
    }


async def create_export_job(
    user_id: str,
    knowledge_base_id: str,
    preset: str,
    options: dict[str, Any] | None = None,
) -> dict[str, Any]:
    job = KBExportJobDB(
        user_id=user_id,
        knowledge_base_id=knowledge_base_id,
        preset=preset,
        options=options or {},
        status="queued",
        progress={"stage": "queued", "percentage": 0, "message": "等待导出"},
    )
    factory = get_session_factory()
    async with factory() as session:
        session.add(job)
        await session.commit()
        await session.refresh(job)
        return export_job_to_dict(job)


async def get_export_job(job_id: str, user_id: str | None = None) -> dict[str, Any] | None:
    factory = get_session_factory()
    async with factory() as session:
        stmt = select(KBExportJobDB).where(KBExportJobDB.id == job_id)
        if user_id is not None:
            stmt = stmt.where(KBExportJobDB.user_id == user_id)
        job = (await session.execute(stmt)).scalar_one_or_none()
        return export_job_to_dict(job) if job is not None else None


async def list_export_jobs(user_id: str, limit: int = 50) -> list[dict[str, Any]]:
    factory = get_session_factory()
    async with factory() as session:
        rows = (
            await session.execute(
                select(KBExportJobDB)
                .where(KBExportJobDB.user_id == user_id)
                .order_by(KBExportJobDB.created_at.desc())
                .limit(limit)
            )
        ).scalars().all()
        return [export_job_to_dict(job) for job in rows]


async def update_export_job(job_id: str, **fields: Any) -> dict[str, Any] | None:
    factory = get_session_factory()
    async with factory() as session:
        job = await session.get(KBExportJobDB, job_id)
        if job is None:
            return None
        if (
            job.status in _TERMINAL_EXPORT
            and "status" in fields
            and fields["status"] != job.status
            and not (job.status == "ready" and fields["status"] == "expired")
        ):
            return export_job_to_dict(job)
        for key, value in fields.items():
            if key in _EXPORT_FIELDS:
                setattr(job, key, value)
        job.updated_at = datetime.now(UTC)
        await session.commit()
        await session.refresh(job)
        return export_job_to_dict(job)


async def delete_export_job_record(job_id: str, user_id: str) -> bool:
    factory = get_session_factory()
    async with factory() as session:
        result = await session.execute(
            delete(KBExportJobDB).where(
                KBExportJobDB.id == job_id, KBExportJobDB.user_id == user_id
            )
        )
        await session.commit()
        return bool(result.rowcount)


async def create_import_job(
    user_id: str,
    package_filename: str,
    package_path: str,
    package_sha256: str,
    package_size: int,
    *,
    job_id: str | None = None,
) -> dict[str, Any]:
    from datetime import timedelta

    from kb_package.format import IMPORT_TTL_HOURS

    now = datetime.now(UTC)
    job_kwargs: dict[str, Any] = {
        "expires_at": now + timedelta(hours=IMPORT_TTL_HOURS),
        "user_id": user_id,
        "package_filename": package_filename,
        "package_path": package_path,
        "package_sha256": package_sha256,
        "package_size": package_size,
        "status": "uploaded",
        "progress": {"stage": "uploaded", "percentage": 5, "message": "归档包已上传"},
    }
    if job_id:
        job_kwargs["id"] = job_id
    job = KBImportJobDB(**job_kwargs)
    factory = get_session_factory()
    async with factory() as session:
        session.add(job)
        await session.commit()
        await session.refresh(job)
        return import_job_to_dict(job)


async def get_import_job(job_id: str, user_id: str | None = None) -> dict[str, Any] | None:
    factory = get_session_factory()
    async with factory() as session:
        stmt = select(KBImportJobDB).where(KBImportJobDB.id == job_id)
        if user_id is not None:
            stmt = stmt.where(KBImportJobDB.user_id == user_id)
        job = (await session.execute(stmt)).scalar_one_or_none()
        return import_job_to_dict(job) if job is not None else None


async def get_import_job_row(job_id: str) -> dict[str, Any] | None:
    """返回 worker 需要的内部字段（含本地归档路径，不对外暴露）。"""
    factory = get_session_factory()
    async with factory() as session:
        job = await session.get(KBImportJobDB, job_id)
        if job is None:
            return None
        data = import_job_to_dict(job)
        data["packagePath"] = job.package_path
        data["errorsPath"] = job.errors_path
        return data


async def list_import_jobs(user_id: str, limit: int = 50) -> list[dict[str, Any]]:
    factory = get_session_factory()
    async with factory() as session:
        rows = (
            await session.execute(
                select(KBImportJobDB)
                .where(KBImportJobDB.user_id == user_id)
                .order_by(KBImportJobDB.created_at.desc())
                .limit(limit)
            )
        ).scalars().all()
        return [import_job_to_dict(job) for job in rows]


async def update_import_job(job_id: str, **fields: Any) -> dict[str, Any] | None:
    factory = get_session_factory()
    async with factory() as session:
        job = await session.get(KBImportJobDB, job_id)
        if job is None:
            return None
        if (
            job.status in _TERMINAL_IMPORT
            and "status" in fields
            and fields["status"] != job.status
            and fields["status"] != "expired"
        ):
            return import_job_to_dict(job)
        for key, value in fields.items():
            if key in _IMPORT_FIELDS:
                setattr(job, key, value)
        job.updated_at = datetime.now(UTC)
        await session.commit()
        await session.refresh(job)
        return import_job_to_dict(job)


async def reopen_import_job_for_retry(job_id: str, user_id: str) -> dict[str, Any] | None:
    """将 failed/partial_failed 导入任务重新置为 queued，允许 Celery 重试失败条目。"""
    factory = get_session_factory()
    async with factory() as session:
        job = await session.get(KBImportJobDB, job_id)
        if job is None or job.user_id != user_id:
            return None
        if job.status not in {"failed", "partial_failed"}:
            return None
        job.status = "queued"
        job.error = None
        job.completed_at = None
        job.retry_count = int(job.retry_count or 0) + 1
        job.progress = {"stage": "queued", "percentage": 5, "message": "等待重试失败条目"}
        job.updated_at = datetime.now(UTC)
        await session.commit()
        await session.refresh(job)
        return import_job_to_dict(job)


async def delete_import_job_record(job_id: str, user_id: str) -> bool:
    factory = get_session_factory()
    async with factory() as session:
        job = await session.get(KBImportJobDB, job_id)
        if job is None or job.user_id != user_id:
            return False
        await session.execute(
            delete(KBImportItemMapDB).where(KBImportItemMapDB.job_id == job_id)
        )
        await session.delete(job)
        await session.commit()
        return True


async def upsert_item_map(
    job_id: str,
    source_item_id: str,
    *,
    target_item_id: str | None = None,
    action: str,
    status: str,
    error: str | None = None,
) -> None:
    factory = get_session_factory()
    async with factory() as session:
        row = (
            await session.execute(
                select(KBImportItemMapDB).where(
                    KBImportItemMapDB.job_id == job_id,
                    KBImportItemMapDB.source_item_id == source_item_id,
                )
            )
        ).scalar_one_or_none()
        if row is None:
            row = KBImportItemMapDB(job_id=job_id, source_item_id=source_item_id)
            session.add(row)
        row.target_item_id = target_item_id
        row.action = action
        row.status = status
        row.error = error
        await session.commit()


async def list_item_maps(job_id: str) -> list[dict[str, Any]]:
    factory = get_session_factory()
    async with factory() as session:
        rows = (
            await session.execute(
                select(KBImportItemMapDB)
                .where(KBImportItemMapDB.job_id == job_id)
                .order_by(KBImportItemMapDB.created_at.asc())
            )
        ).scalars().all()
        return [
            {
                "id": row.id,
                "jobId": row.job_id,
                "sourceItemId": row.source_item_id,
                "targetItemId": row.target_item_id,
                "action": row.action,
                "status": row.status,
                "error": row.error,
            }
            for row in rows
        ]


async def find_items_by_external_ids(
    user_id: str, knowledge_base_id: str, external_ids: list[str]
) -> dict[str, dict[str, str]]:
    """按 external_id 批量查询目标库已有条目，返回 externalId -> 条目摘要。"""
    if not external_ids:
        return {}
    factory = get_session_factory()
    result: dict[str, dict[str, str]] = {}
    async with factory() as session:
        # 分批避免 SQLite/PG 参数上限。
        for start in range(0, len(external_ids), 500):
            batch = external_ids[start : start + 500]
            rows = (
                await session.execute(
                    select(
                        KnowledgeItemDB.external_id,
                        KnowledgeItemDB.id,
                        KnowledgeItemDB.name,
                    ).where(
                        KnowledgeItemDB.user_id == user_id,
                        KnowledgeItemDB.knowledge_base_id == knowledge_base_id,
                        KnowledgeItemDB.external_id.in_(batch),
                    )
                )
            ).all()
            for ext, item_id, name in rows:
                if ext:
                    result[ext] = {"id": item_id, "name": name}
    return result


async def find_item_by_external_id(
    user_id: str, knowledge_base_id: str, external_id: str
) -> KnowledgeItemDB | None:
    factory = get_session_factory()
    async with factory() as session:
        return (
            await session.execute(
                select(KnowledgeItemDB).where(
                    KnowledgeItemDB.user_id == user_id,
                    KnowledgeItemDB.knowledge_base_id == knowledge_base_id,
                    KnowledgeItemDB.external_id == external_id,
                )
            )
        ).scalar_one_or_none()


def _unused(_: AsyncSession) -> None:  # pragma: no cover - 保留类型引用
    return None
