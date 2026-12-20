"""知识库导出中心/导入向导 API 的状态与错误契约。"""
from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest


@pytest.fixture
def fake_kb(monkeypatch):
    kb = SimpleNamespace(
        id="kb-1",
        user_id="admin-login",
        name="产品知识库",
        description="",
        embed_model="bge-m3",
        parser_config={},
    )
    monkeypatch.setattr(
        "repository.knowledge_bases.get_kb", AsyncMock(return_value=kb)
    )
    monkeypatch.setattr("routers.knowledge_transfer._schedule_export", lambda job_id: None)
    monkeypatch.setattr("routers.knowledge_transfer._schedule_import", lambda job_id, retry=False: None)
    return kb


def test_export_job_lifecycle_and_download_guards(client, fake_kb):
    resp = client.post(
        "/api/knowledge-exports",
        json={"knowledgeBaseId": "kb-1", "preset": "archive", "options": {}},
    )
    assert resp.status_code == 200, resp.text
    job = resp.json()
    assert job["status"] == "queued" and job["preset"] == "archive"

    listed = client.get("/api/knowledge-exports", params={"kbId": "kb-1"})
    assert listed.status_code == 200
    assert any(item["id"] == job["id"] for item in listed.json())

    # 未完成不可下载
    assert client.get(f"/api/knowledge-exports/{job['id']}/download").status_code == 409
    cancelled = client.post(f"/api/knowledge-exports/{job['id']}/cancel")
    assert cancelled.status_code == 200 and cancelled.json()["status"] == "cancelled"
    assert client.post(f"/api/knowledge-exports/{job['id']}/cancel").status_code == 409
    deleted = client.delete(f"/api/knowledge-exports/{job['id']}")
    assert deleted.status_code == 200 and deleted.json()["deleted"] is True
    assert client.get(f"/api/knowledge-exports/{job['id']}").status_code == 404


def test_import_upload_validation_and_preflight_failure(client, fake_kb):
    bad = client.post(
        "/api/knowledge-imports/uploads",
        files={"file": ("archive.txt", b"not a zip", "text/plain")},
    )
    assert bad.status_code == 400

    uploaded = client.post(
        "/api/knowledge-imports/uploads",
        files={"file": ("archive.zip", b"not a real zip container", "application/zip")},
    )
    assert uploaded.status_code == 200, uploaded.text
    job = uploaded.json()
    assert job["status"] == "uploaded" and job["packageSize"] > 0

    listed = client.get("/api/knowledge-imports")
    assert any(item["id"] == job["id"] for item in listed.json())

    # 损坏 ZIP 预检失败后回到 uploaded 并显露错误
    preflight = client.post(f"/api/knowledge-imports/{job['id']}/preflight", json={"mode": "auto"})
    assert preflight.status_code == 400
    after = client.get(f"/api/knowledge-imports/{job['id']}").json()
    assert after["status"] == "uploaded" and after["error"]

    # 未完成预检不可提交
    commit = client.post(f"/api/knowledge-imports/{job['id']}/commit", json={})
    assert commit.status_code == 409


def test_export_routes_error_expiry_and_download(client, fake_kb, monkeypatch, tmp_path):

    from kb_package.paths import export_artifact_path

    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path))
    monkeypatch.setenv("AUTH_BYPASS", "1")

    async def no_kb(*args, **kwargs):
        return None

    monkeypatch.setattr("repository.knowledge_bases.get_kb", no_kb)
    assert client.post(
        "/api/knowledge-exports",
        json={"knowledgeBaseId": "missing", "preset": "archive", "options": {}},
    ).status_code == 404
    monkeypatch.setattr("repository.knowledge_bases.get_kb", AsyncMock(return_value=fake_kb))

    def fail_schedule(job_id):
        raise RuntimeError("queue down")

    monkeypatch.setattr("routers.knowledge_transfer._schedule_export", fail_schedule)
    failed = client.post(
        "/api/knowledge-exports",
        json={"knowledgeBaseId": "kb-1", "preset": "archive", "options": {}},
    )
    assert failed.status_code == 200 and failed.json()["status"] == "failed"
    monkeypatch.setattr("routers.knowledge_transfer._schedule_export", lambda job_id: None)

    for method, url in [
        ("get", "/api/knowledge-exports/nope"),
        ("post", "/api/knowledge-exports/nope/cancel"),
        ("delete", "/api/knowledge-exports/nope"),
        ("get", "/api/knowledge-exports/nope/download"),
    ]:
        resp = getattr(client, method)(url)
        assert resp.status_code == 404

    expired_job = {
        "id": "e-exp",
        "knowledgeBaseId": "kb-1",
        "preset": "archive",
        "status": "ready",
        "expiresAt": "2000-01-01T00:00:00+00:00",
        "hasArtifact": True,
    }
    monkeypatch.setattr(
        "routers.knowledge_transfer.get_export_job", AsyncMock(return_value=expired_job)
    )
    monkeypatch.setattr(
        "routers.knowledge_transfer.update_export_job",
        AsyncMock(return_value={**expired_job, "status": "expired"}),
    )
    assert client.get("/api/knowledge-exports/e-exp/download").status_code == 410

    artifact = export_artifact_path("e-ready")
    artifact.write_bytes(b"zip-data")
    ready_job = {
        "id": "e-ready",
        "knowledgeBaseId": "kb-1",
        "preset": "csv",
        "status": "ready",
        "expiresAt": None,
        "hasArtifact": True,
    }
    monkeypatch.setattr(
        "routers.knowledge_transfer.get_export_job", AsyncMock(return_value=ready_job)
    )
    monkeypatch.setattr(
        "routers.knowledge_transfer.delete_export_job_record", AsyncMock(return_value=True)
    )
    monkeypatch.setattr("routers.knowledge_transfer.log_audit", AsyncMock())
    downloaded = client.get("/api/knowledge-exports/e-ready/download")
    assert downloaded.status_code == 200
    assert downloaded.content == b"zip-data"
    deleted = client.delete("/api/knowledge-exports/e-ready")
    assert deleted.status_code == 200 and deleted.json()["deleted"] is True


def test_import_routes_branches(client, monkeypatch, tmp_path):
    from kb_package.archive import PackageError

    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path))
    monkeypatch.setattr("routers.knowledge_transfer.log_audit", AsyncMock())

    # 超出大小与空文件
    monkeypatch.setattr("routers.knowledge_transfer.KB_IMPORT_MAX_ARCHIVE_BYTES", 5)
    too_big = client.post(
        "/api/knowledge-imports/uploads",
        files={"file": ("a.zip", b"123456", "application/zip")},
    )
    assert too_big.status_code >= 400
    monkeypatch.setattr("routers.knowledge_transfer.KB_IMPORT_MAX_ARCHIVE_BYTES", 1024 * 1024)
    empty = client.post(
        "/api/knowledge-imports/uploads",
        files={"file": ("a.zip", b"", "application/zip")},
    )
    assert empty.status_code == 400

    # 预检错误映射
    for code, expected in [("IMPORT_EXPIRED", 410), ("IMPORT_NOT_FOUND", 404), ("OTHER", 400)]:
        monkeypatch.setattr(
            "routers.knowledge_transfer.plan_import",
            AsyncMock(side_effect=PackageError(code, "x")),
        )
        resp = client.post("/api/knowledge-imports/j1/preflight", json={})
        assert resp.status_code == expected

    monkeypatch.setattr("routers.knowledge_transfer.get_import_job", AsyncMock(return_value=None))
    assert client.get("/api/knowledge-imports/nope").status_code == 404
    assert client.post("/api/knowledge-imports/nope/commit", json={}).status_code == 404
    assert client.post("/api/knowledge-imports/nope/retry").status_code == 404
    assert client.post("/api/knowledge-imports/nope/cancel").status_code == 404
    assert client.delete("/api/knowledge-imports/nope").status_code == 404

    base_job = {
        "id": "j1",
        "status": "uploaded",
        "expiresAt": None,
        "plan": {},
        "options": {},
    }
    monkeypatch.setattr(
        "routers.knowledge_transfer.get_import_job", AsyncMock(return_value=base_job)
    )
    assert client.post("/api/knowledge-imports/j1/commit", json={}).status_code == 409

    planned = {**base_job, "status": "planned", "plan": {"availableModes": ["auto", "restore_chunks"]}}
    monkeypatch.setattr(
        "routers.knowledge_transfer.get_import_job", AsyncMock(return_value=planned)
    )
    expired = {**planned, "expiresAt": "2000-01-01T00:00:00+00:00"}
    monkeypatch.setattr(
        "routers.knowledge_transfer.get_import_job", AsyncMock(return_value=expired)
    )
    monkeypatch.setattr(
        "routers.knowledge_transfer.update_import_job", AsyncMock(return_value=expired)
    )
    assert client.post("/api/knowledge-imports/j1/commit", json={}).status_code == 410

    monkeypatch.setattr(
        "routers.knowledge_transfer.get_import_job", AsyncMock(return_value=planned)
    )

    async def no_kb(*args, **kwargs):
        return None

    monkeypatch.setattr("repository.knowledge_bases.get_kb", no_kb)
    resp = client.post("/api/knowledge-imports/j1/commit", json={"targetKbId": "missing"})
    assert resp.status_code == 404

    # 模式不受支持
    resp = client.post("/api/knowledge-imports/j1/commit", json={"mode": "reparse"})
    assert resp.status_code == 400

    monkeypatch.setattr(
        "routers.knowledge_transfer.update_import_job",
        AsyncMock(side_effect=lambda job_id, **fields: {**planned, **fields}),
    )

    def fail_schedule(job_id, retry_failed=False):
        raise RuntimeError("queue down")

    monkeypatch.setattr("routers.knowledge_transfer._schedule_import", fail_schedule)
    failed = client.post("/api/knowledge-imports/j1/commit", json={"mode": "auto"})
    assert failed.status_code == 200 and failed.json()["status"] == "failed"

    # 重试
    monkeypatch.setattr(
        "routers.knowledge_transfer.reopen_import_job_for_retry", AsyncMock(return_value=None)
    )
    assert client.post("/api/knowledge-imports/j1/retry").status_code == 409
    monkeypatch.setattr(
        "routers.knowledge_transfer.reopen_import_job_for_retry",
        AsyncMock(return_value={**planned, "status": "queued"}),
    )
    retried = client.post("/api/knowledge-imports/j1/retry")
    assert retried.status_code == 200 and retried.json()["status"] == "failed"

    # 取消
    terminal = {**base_job, "status": "completed"}
    monkeypatch.setattr(
        "routers.knowledge_transfer.get_import_job", AsyncMock(return_value=terminal)
    )
    assert client.post("/api/knowledge-imports/j1/cancel").status_code == 409
    active = {**base_job, "status": "queued"}
    monkeypatch.setattr(
        "routers.knowledge_transfer.get_import_job", AsyncMock(return_value=active)
    )
    cancelled = client.post("/api/knowledge-imports/j1/cancel")
    assert cancelled.status_code == 200 and cancelled.json()["status"] == "cancelled"

    # 错误报告下载
    monkeypatch.setattr(
        "routers.knowledge_transfer.get_import_job_row", AsyncMock(return_value=None)
    )
    assert client.get("/api/knowledge-imports/j1/errors").status_code == 404
    errors_file = tmp_path / "err.jsonl"
    errors_file.write_text("{}\n", encoding="utf-8")
    row = {"userId": "someone-else", "packagePath": "", "errorsPath": str(errors_file)}
    monkeypatch.setattr(
        "routers.knowledge_transfer.get_import_job_row", AsyncMock(return_value=row)
    )
    assert client.get("/api/knowledge-imports/j1/errors").status_code == 404

    # 删除终态任务：清理包与错误报告
    monkeypatch.setattr(
        "routers.knowledge_transfer.get_import_job", AsyncMock(return_value=terminal)
    )
    pkg = tmp_path / "pkg.zip"
    pkg.write_bytes(b"zip")
    own_row = {"userId": "admin-login", "packagePath": str(pkg), "errorsPath": str(errors_file)}
    monkeypatch.setattr(
        "routers.knowledge_transfer.get_import_job_row", AsyncMock(return_value=own_row)
    )
    monkeypatch.setattr(
        "routers.knowledge_transfer.delete_import_job_record", AsyncMock(return_value=True)
    )
    deleted = client.delete("/api/knowledge-imports/j1")
    assert deleted.status_code == 200 and deleted.json()["deleted"] is True
    assert not pkg.exists()

    # 下载错误报告成功分支
    errors_file.write_text("{}\n", encoding="utf-8")
    own_row = {
        "userId": "admin-login",
        "packagePath": str(pkg),
        "errorsPath": str(errors_file),
    }
    monkeypatch.setattr(
        "routers.knowledge_transfer.get_import_job_row", AsyncMock(return_value=own_row)
    )
    report = client.get("/api/knowledge-imports/j1/errors")
    assert report.status_code == 200 and report.content == b"{}\n"
