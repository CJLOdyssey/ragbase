"""知识库归档导出中心与导入向导 API。"""

from __future__ import annotations

import asyncio
import hashlib
import re
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

from auth import get_user_id
from core.audit import log_audit
from core.error_codes import ErrorCode, error_response
from core.infra.logging_config import get_logger
from fastapi import APIRouter, File, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse
from kb_package.archive import PackageError
from kb_package.format import (
    EXPORT_PRESETS,
    IMPORT_ACTIVE_STATUSES,
    KB_IMPORT_MAX_ARCHIVE_BYTES,
    PRESET_ARCHIVE,
)
from kb_package.importer import CONFLICT_POLICIES, IMPORT_MODES, plan_import
from kb_package.paths import (
    export_artifact_path,
    import_errors_path,
    import_package_path,
    is_expired,
)
from pydantic import BaseModel, Field
from pydantic.alias_generators import to_camel
from repository.kb_transfer_jobs import (
    create_export_job,
    create_import_job,
    delete_export_job_record,
    delete_import_job_record,
    get_export_job,
    get_import_job,
    get_import_job_row,
    list_export_jobs,
    list_import_jobs,
    reopen_import_job_for_retry,
    update_export_job,
    update_import_job,
)

logger = get_logger(__name__)
router = APIRouter(tags=["knowledge-transfer"])

_UPLOAD_CHUNK_BYTES = 1024 * 1024


class ExportCreateIn(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}

    knowledge_base_id: str
    preset: Literal["archive", "originals", "csv"] = PRESET_ARCHIVE
    options: dict[str, Any] = Field(default_factory=dict)


class PreflightIn(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}

    target_kb_id: str | None = None
    conflict_policy: Literal["skip", "overwrite", "create_copy"] = "skip"
    mode: Literal["auto", "restore_chunks", "reparse"] = "auto"


class CommitIn(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}

    target_kb_id: str | None = None
    conflict_policy: Literal["skip", "overwrite", "create_copy"] | None = None
    mode: Literal["auto", "restore_chunks", "reparse"] | None = None
    item_overrides: dict[str, Literal["skip", "overwrite", "create_copy"]] = Field(
        default_factory=dict
    )


def _expired_iso(value: Any) -> bool:
    if not value or not isinstance(value, str):
        return False
    try:
        return is_expired(datetime.fromisoformat(value))
    except ValueError:
        return False


async def _expire_export_if_needed(job: dict[str, Any]) -> dict[str, Any]:
    if job.get("status") == "ready" and _expired_iso(job.get("expiresAt")):
        path = export_artifact_path(job["id"])
        path.unlink(missing_ok=True)
        updated = await update_export_job(
            job["id"],
            status="expired",
            artifact_path=None,
            progress={"stage": "expired", "percentage": 100, "message": "导出文件已过期，请重新导出"},
        )
        return updated or job
    return job


def _package_http_error(exc: PackageError) -> HTTPException:
    status = 400
    if exc.code in {"IMPORT_NOT_FOUND", "KB_NOT_FOUND"}:
        status = 404
    elif exc.code == "IMPORT_EXPIRED":
        status = 410
    return HTTPException(status_code=status, detail={"error": {"code": exc.code, "message": exc.message}})


def _schedule_export(job_id: str) -> None:
    from tasks.registry import export_knowledge_base

    export_knowledge_base.delay(job_id)


def _schedule_import(job_id: str, retry_failed: bool = False) -> None:
    from tasks.registry import import_knowledge_base

    if retry_failed:
        import_knowledge_base.delay(job_id, True)
    else:
        import_knowledge_base.delay(job_id)


@router.get("/api/knowledge-exports")
async def list_knowledge_exports(
    request: Request,
    kb_id: str | None = Query(None),
) -> list[dict[str, Any]]:
    """列出当前用户的导出任务（导出中心跨页面恢复）。"""
    user_id = get_user_id(request)
    jobs = await list_export_jobs(user_id)
    if kb_id:
        jobs = [job for job in jobs if job["knowledgeBaseId"] == kb_id]
    return [await _expire_export_if_needed(job) for job in jobs]


@router.post("/api/knowledge-exports")
async def create_knowledge_export(request: Request, payload: ExportCreateIn) -> dict[str, Any]:
    """创建异步导出任务并立即返回 queued 任务，前端轮询进度。"""
    user_id = get_user_id(request)
    if payload.preset not in EXPORT_PRESETS:
        raise error_response(ErrorCode.INVALID_REQUEST, detail="不支持的导出预设")
    from repository.knowledge_bases import get_kb

    kb = await get_kb(payload.knowledge_base_id, user_id)
    if kb is None:
        raise HTTPException(status_code=404, detail="知识库不存在或无权访问")
    job = await create_export_job(user_id, payload.knowledge_base_id, payload.preset, payload.options)
    try:
        _schedule_export(job["id"])
    except Exception:  # noqa: BLE001 — 队列不可用时显式落 failed，UI 可见可重试
        logger.exception("kb export enqueue failed | job=%s", job["id"])
        job = await update_export_job(
            job["id"],
            status="failed",
            error="导出任务排队失败，请稍后重试",
            progress={"stage": "failed", "percentage": 0, "message": "导出任务排队失败，请稍后重试"},
        ) or job
    await log_audit(
        "export",
        "knowledge_base",
        kb.name,
        f"导出知识库归档包 preset={payload.preset} job={job['id']}",
    )
    return job


@router.get("/api/knowledge-exports/{job_id}")
async def get_knowledge_export(request: Request, job_id: str) -> dict[str, Any]:
    user_id = get_user_id(request)
    job = await get_export_job(job_id, user_id)
    if job is None:
        raise HTTPException(status_code=404, detail="导出任务不存在或无权访问")
    return await _expire_export_if_needed(job)


@router.get("/api/knowledge-exports/{job_id}/download")
async def download_knowledge_export(request: Request, job_id: str) -> FileResponse:
    user_id = get_user_id(request)
    job = await get_export_job(job_id, user_id)
    if job is None:
        raise HTTPException(status_code=404, detail="导出任务不存在或无权访问")
    job = await _expire_export_if_needed(job)
    if job["status"] == "expired":
        raise HTTPException(status_code=410, detail="导出文件已过期，请重新导出")
    if job["status"] != "ready" or not job.get("hasArtifact"):
        raise HTTPException(status_code=409, detail="导出任务尚未完成，暂不可下载")
    path = export_artifact_path(job_id)
    if not path.is_file():
        raise HTTPException(status_code=404, detail="导出文件已被清理，请重新导出")
    from repository.knowledge_bases import get_kb

    kb = await get_kb(job["knowledgeBaseId"], user_id)
    raw_name = (kb.name if kb else "knowledge-base") or "knowledge-base"
    safe_name = re.sub(r"[\\/:*?\"<>|\x00-\x1f]", "_", raw_name).strip()[:80] or "knowledge-base"
    suffix = {"archive": ".archive.zip", "originals": ".originals.zip", "csv": ".csv.zip"}.get(
        job["preset"], ".zip"
    )
    return FileResponse(
        path,
        media_type="application/zip",
        filename=f"{safe_name}{suffix}",
    )


@router.post("/api/knowledge-exports/{job_id}/cancel")
async def cancel_knowledge_export(request: Request, job_id: str) -> dict[str, Any]:
    user_id = get_user_id(request)
    job = await get_export_job(job_id, user_id)
    if job is None:
        raise HTTPException(status_code=404, detail="导出任务不存在或无权访问")
    if job["status"] not in {"queued", "running"}:
        raise HTTPException(status_code=409, detail="当前导出任务状态不可取消")
    updated = await update_export_job(
        job_id,
        status="cancelled",
        progress={"stage": "cancelled", "percentage": 0, "message": "导出已取消"},
    )
    return updated or job


@router.delete("/api/knowledge-exports/{job_id}")
async def delete_knowledge_export(request: Request, job_id: str) -> dict[str, Any]:
    user_id = get_user_id(request)
    job = await get_export_job(job_id, user_id)
    if job is None:
        raise HTTPException(status_code=404, detail="导出任务不存在或无权访问")
    if job["status"] in {"queued", "running"}:
        updated = await update_export_job(
            job_id,
            status="cancelled",
            progress={"stage": "cancelled", "percentage": 0, "message": "导出已取消"},
        )
        return {"deleted": False, "cancelled": True, "job": updated or job}
    export_artifact_path(job_id).unlink(missing_ok=True)
    await delete_export_job_record(job_id, user_id)
    await log_audit("delete", "knowledge_export", job_id, "删除知识库导出记录")
    return {"deleted": True}


@router.post("/api/knowledge-imports/uploads")
async def upload_knowledge_import(
    request: Request,
    file: UploadFile = File(...),  # noqa: B008 — FastAPI 文件上传惯用法
) -> dict[str, Any]:
    """上传归档包到受控目录，创建 uploaded 任务等待预检。"""
    user_id = get_user_id(request)
    raw_name = Path(file.filename or "archive.zip").name
    if not raw_name.lower().endswith(".zip"):
        raise error_response(ErrorCode.INVALID_REQUEST, detail="请上传 .zip 格式的知识库归档包")
    job_id = str(uuid.uuid4())
    dest = import_package_path(job_id)
    digest = hashlib.sha256()
    total = 0
    try:
        with dest.open("wb") as handle:
            while True:
                chunk = await file.read(_UPLOAD_CHUNK_BYTES)
                if not chunk:
                    break
                total += len(chunk)
                if total > KB_IMPORT_MAX_ARCHIVE_BYTES:
                    raise error_response(
                        ErrorCode.ATTACHMENT_TOO_LARGE,
                        detail=f"归档包超过大小上限（{KB_IMPORT_MAX_ARCHIVE_BYTES // (1024 * 1024)} MB）",
                    )
                digest.update(chunk)
                await asyncio.to_thread(handle.write, chunk)
        if total <= 0:
            raise error_response(ErrorCode.INVALID_REQUEST, detail="归档包内容为空")
        job = await create_import_job(
            user_id,
            raw_name[:256],
            str(dest),
            digest.hexdigest(),
            total,
            job_id=job_id,
        )
    except Exception:
        dest.unlink(missing_ok=True)
        raise
    await log_audit("upload", "knowledge_import", raw_name, f"上传知识库归档包 job={job_id}")
    return job


@router.get("/api/knowledge-imports")
async def list_knowledge_imports(request: Request) -> list[dict[str, Any]]:
    user_id = get_user_id(request)
    return await list_import_jobs(user_id)


@router.get("/api/knowledge-imports/{job_id}")
async def get_knowledge_import(request: Request, job_id: str) -> dict[str, Any]:
    user_id = get_user_id(request)
    job = await get_import_job(job_id, user_id)
    if job is None:
        raise HTTPException(status_code=404, detail="导入任务不存在或无权访问")
    return job


@router.post("/api/knowledge-imports/{job_id}/preflight")
async def preflight_knowledge_import(
    request: Request,
    job_id: str,
    payload: PreflightIn | None = None,
) -> dict[str, Any]:
    user_id = get_user_id(request)
    body = payload or PreflightIn()
    try:
        job = await plan_import(
            job_id,
            user_id,
            target_kb_id=body.target_kb_id,
            conflict_policy=body.conflict_policy,
            mode=body.mode,
        )
    except PackageError as exc:
        raise _package_http_error(exc) from exc
    await log_audit("preflight", "knowledge_import", job_id, "预检知识库归档包")
    return job


@router.post("/api/knowledge-imports/{job_id}/commit")
async def commit_knowledge_import(
    request: Request,
    job_id: str,
    payload: CommitIn | None = None,
) -> dict[str, Any]:
    user_id = get_user_id(request)
    body = payload or CommitIn()
    job = await get_import_job(job_id, user_id)
    if job is None:
        raise HTTPException(status_code=404, detail="导入任务不存在或无权访问")
    if job["status"] not in {"planned"}:
        raise HTTPException(status_code=409, detail="请先完成归档包预检后再开始导入")
    if _expired_iso(job.get("expiresAt")):
        await update_import_job(
            job_id,
            status="expired",
            progress={"stage": "expired", "percentage": 0, "message": "导入任务已过期"},
        )
        raise HTTPException(status_code=410, detail="导入任务已过期，请重新上传归档包")
    plan = job.get("plan") or {}
    existing_options = job.get("options") or {}
    mode = body.mode or existing_options.get("mode") or "auto"
    conflict_policy = body.conflict_policy or existing_options.get("conflictPolicy") or "skip"
    if conflict_policy not in CONFLICT_POLICIES:
        raise error_response(ErrorCode.INVALID_REQUEST, detail="不支持的冲突策略")
    if mode not in IMPORT_MODES:
        raise error_response(ErrorCode.INVALID_REQUEST, detail="不支持的导入模式")
    available = plan.get("availableModes") or []
    if mode != "auto" and available and mode not in available:
        raise error_response(ErrorCode.INVALID_REQUEST, detail="当前归档包不支持该导入模式")
    target_kb_id = (
        body.target_kb_id if body.target_kb_id is not None else existing_options.get("targetKbId")
    )
    if target_kb_id:
        from repository.knowledge_bases import get_kb

        if await get_kb(target_kb_id, user_id) is None:
            raise HTTPException(status_code=404, detail="目标知识库不存在或无权访问")
    if body.item_overrides:
        for source_id, action in body.item_overrides.items():
            if action not in CONFLICT_POLICIES:
                raise error_response(ErrorCode.INVALID_REQUEST, detail=f"条目 {source_id} 的冲突动作非法")
    options = {
        **existing_options,
        "targetKbId": target_kb_id,
        "mode": mode,
        "conflictPolicy": conflict_policy,
        "itemOverrides": body.item_overrides or {},
    }
    updated = await update_import_job(
        job_id,
        status="queued",
        target_kb_id=target_kb_id,
        options=options,
        error=None,
        progress={"stage": "queued", "percentage": 5, "message": "等待导入任务执行"},
    )
    job = updated or job
    try:
        _schedule_import(job_id)
    except Exception:  # noqa: BLE001
        logger.exception("kb import enqueue failed | job=%s", job_id)
        job = await update_import_job(
            job_id,
            status="failed",
            error="导入任务排队失败，请稍后重试",
            progress={"stage": "failed", "percentage": 0, "message": "导入任务排队失败，请稍后重试"},
        ) or job
    await log_audit(
        "import",
        "knowledge_import",
        job_id,
        f"提交归档导入 mode={mode} conflict={conflict_policy} target_kb={target_kb_id}",
    )
    return job


@router.post("/api/knowledge-imports/{job_id}/retry")
async def retry_knowledge_import(request: Request, job_id: str) -> dict[str, Any]:
    user_id = get_user_id(request)
    job = await get_import_job(job_id, user_id)
    if job is None:
        raise HTTPException(status_code=404, detail="导入任务不存在或无权访问")
    reopened = await reopen_import_job_for_retry(job_id, user_id)
    if reopened is None:
        raise HTTPException(status_code=409, detail="仅失败或部分失败的导入任务可以重试")
    try:
        _schedule_import(job_id, retry_failed=True)
    except Exception:  # noqa: BLE001
        logger.exception("kb import retry enqueue failed | job=%s", job_id)
        reopened = await update_import_job(
            job_id,
            status="failed",
            error="重试任务排队失败，请稍后重试",
            progress={"stage": "failed", "percentage": 0, "message": "重试任务排队失败，请稍后重试"},
        ) or reopened
    return reopened


@router.post("/api/knowledge-imports/{job_id}/cancel")
async def cancel_knowledge_import(request: Request, job_id: str) -> dict[str, Any]:
    user_id = get_user_id(request)
    job = await get_import_job(job_id, user_id)
    if job is None:
        raise HTTPException(status_code=404, detail="导入任务不存在或无权访问")
    if job["status"] in {"completed", "partial_failed", "failed", "cancelled", "expired"}:
        raise HTTPException(status_code=409, detail="当前导入任务状态不可取消")
    updated = await update_import_job(
        job_id,
        status="cancelled",
        completed_at=datetime.now(UTC),
        progress={"stage": "cancelled", "percentage": 0, "message": "导入已取消"},
    )
    return updated or job


@router.get("/api/knowledge-imports/{job_id}/errors")
async def download_import_errors(request: Request, job_id: str) -> FileResponse:
    user_id = get_user_id(request)
    row = await get_import_job_row(job_id)
    if row is None or row["userId"] != user_id:
        raise HTTPException(status_code=404, detail="导入任务不存在或无权访问")
    errors_path = row.get("errorsPath")
    path = Path(errors_path) if errors_path else import_errors_path(job_id)
    if not path.is_file():
        raise HTTPException(status_code=404, detail="错误报告不存在或已清理")
    return FileResponse(
        path,
        media_type="application/x-ndjson; charset=utf-8",
        filename=f"import-errors-{job_id[:8]}.jsonl",
    )


@router.delete("/api/knowledge-imports/{job_id}")
async def delete_knowledge_import(request: Request, job_id: str) -> dict[str, Any]:
    user_id = get_user_id(request)
    job = await get_import_job(job_id, user_id)
    if job is None:
        raise HTTPException(status_code=404, detail="导入任务不存在或无权访问")
    if job["status"] in IMPORT_ACTIVE_STATUSES:
        raise HTTPException(status_code=409, detail="请先取消正在运行的导入任务再删除")
    row = await get_import_job_row(job_id)
    if row is not None:
        Path(row["packagePath"]).unlink(missing_ok=True)
        if row.get("errorsPath"):
            Path(row["errorsPath"]).unlink(missing_ok=True)
    import_errors_path(job_id).unlink(missing_ok=True)
    await delete_import_job_record(job_id, user_id)
    await log_audit("delete", "knowledge_import", job_id, "删除知识库导入任务记录")
    return {"deleted": True}


__all__ = ["router"]
