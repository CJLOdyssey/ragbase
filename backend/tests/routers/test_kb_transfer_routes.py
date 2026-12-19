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
