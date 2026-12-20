"""归档包导出/导入闭环：快照一致性、校验、冲突策略与分块恢复。"""
from __future__ import annotations

import zipfile
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from kb_package.archive import ArchiveWriter, PackageError, verify_archive
from kb_package.exporter import run_export_job
from kb_package.importer import plan_import, run_import_job
from repository.kb_transfer_jobs import (
    create_export_job,
    create_import_job,
    get_export_job,
    get_import_job,
    list_item_maps,
)
from repository.knowledge_bases import create_kb, get_kb
from repository.knowledge_items import create_knowledge_item


class FakeVectorStore:
    """内存向量库替身：只保留导出导入涉及的原始分块读取与写入。"""

    chunks: dict[str, list[dict]] = {}
    staged: list[dict] = []
    cleared: list[str] = []

    def __init__(self) -> None:
        self.chunks = FakeVectorStore.chunks
        self.staged = FakeVectorStore.staged
        self.cleared = FakeVectorStore.cleared

    async def list_knowledge_item_chunks(self, item_id, user_id, limit=500, offset=0):
        rows = self.chunks.get(item_id, [])
        return [dict(row) for row in rows[offset : offset + limit]]

    async def replace_knowledge_item_staged_chunks(self, rows, *, user_id, knowledge_item_id):
        self.staged.extend(rows)
        self.chunks[knowledge_item_id] = [
            {
                "id": row["id"],
                "text": row["text"],
                "tags": row.get("tags") or [],
                "metadata": row.get("metadata") or {},
                "enabled": row.get("enabled", True),
            }
            for row in rows
        ]

    async def clear_knowledge_item(self, item_id):
        self.cleared.append(item_id)
        self.chunks.pop(item_id, None)


@pytest.fixture(autouse=True)
def _fake_env(monkeypatch):
    FakeVectorStore.chunks = {}
    FakeVectorStore.staged = []
    FakeVectorStore.cleared = []
    import rag.rag_store as rag_store
    import routers.models as models_router
    import tasks.index_knowledge_item as index_task

    monkeypatch.setattr(rag_store, "PgVectorStore", FakeVectorStore)
    monkeypatch.setattr(
        index_task,
        "_index_knowledge_item",
        AsyncMock(return_value={"status": "indexed", "skipped": False}),
    )
    monkeypatch.setattr(
        models_router,
        "get_user_models",
        AsyncMock(
            return_value=[
                SimpleNamespace(id="text-embedding-3-small", label="emb", provider="x", type="embedding")
            ]
        ),
    )
    return index_task._index_knowledge_item


async def _seed_kb_with_item(user_id="u1", kb_name="源知识库"):
    from kb_package.paths import upload_root

    upload_root().mkdir(parents=True, exist_ok=True)
    src_file = upload_root() / "manual.pdf"
    src_file.write_bytes(b"fake-pdf-content")
    kb = await create_kb(
        user_id,
        kb_name,
        "描述",
        embed_model="text-embedding-3-small",
        parser_config={"chunk_size": 512, "embed_model": "should-not-leak", "title": "x"},
    )
    item = await create_knowledge_item(
        user_id,
        "产品手册.pdf",
        "document",
        12,
        str(src_file),
        format="pdf",
        knowledge_base_id=kb.id,
        tags=["售前", "v2"],
        parse_config={"chunk_size": 512},
        raw_text_length=100,
    )
    FakeVectorStore.chunks[item.id] = [
        {
            "id": "c1",
            "text": "第一段人工修订内容",
            "tags": ["人工标签"],
            "metadata": {"chunk_index": 0, "qa": {"q": "问题", "a": "答案"}, "custom": 1},
            "enabled": True,
        },
        {
            "id": "c2",
            "text": "被禁用的分块",
            "tags": [],
            "metadata": {"chunk_index": 1},
            "enabled": False,
        },
    ]
    return kb, item


async def test_archive_export_import_roundtrip_restores_chunks(_fake_env, tmp_path):
    kb, item = await _seed_kb_with_item()
    job = await create_export_job("u1", kb.id, "archive", {})
    result = await run_export_job(job["id"])
    assert result["status"] == "ready"
    ready = await get_export_job(job["id"], "u1")
    assert ready["hasArtifact"] is True
    assert ready["counts"]["items"] == 1
    assert ready["counts"]["chunks"] == 2

    artifact = tmp_path / "uploads" / "kb_exports" / f"{job['id']}.zip"
    info = verify_archive(artifact)
    assert info["manifest"]["packageType"] == "ragbase.knowledge-base.archive"
    assert "embed_model" not in info["manifest"]["knowledgeBase"]["parserConfig"]

    uploaded_path = tmp_path / "uploads" / "kb_imports" / "uploads" / "imp1.zip"
    uploaded_path.parent.mkdir(parents=True, exist_ok=True)
    uploaded_path.write_bytes(artifact.read_bytes())
    await create_import_job("u1", "a.zip", str(uploaded_path), "sha", uploaded_path.stat().st_size, job_id="imp1")
    planned = await plan_import("imp1", "u1", mode="auto", conflict_policy="skip")
    assert planned["status"] == "planned"
    assert planned["plan"]["resolvedEmbedModel"] == "text-embedding-3-small"
    assert planned["plan"]["defaultMode"] == "restore_chunks"

    committed = await get_import_job("imp1", "u1")
    # 模拟 commit 写入的选项
    from repository.kb_transfer_jobs import update_import_job

    await update_import_job(
        "imp1",
        status="queued",
        options={**committed["options"], "mode": "auto", "conflictPolicy": "skip"},
    )
    res = await run_import_job("imp1")
    assert res["status"] == "completed"
    assert res["summary"]["created"] == 1
    target_kb_id = res["summary"]["targetKbId"]
    target_kb = await get_kb(target_kb_id, "u1")
    assert target_kb is not None and target_kb.name == "源知识库"
    maps = await list_item_maps("imp1")
    assert len(maps) == 1 and maps[0]["status"] == "success" and maps[0]["targetItemId"]
    rows = FakeVectorStore.chunks[maps[0]["targetItemId"]]
    assert [r["text"] for r in rows] == ["第一段人工修订内容", "被禁用的分块"]
    assert rows[0]["metadata"]["custom"] == 1
    assert rows[0]["metadata"]["qa"] == {"q": "问题", "a": "答案"}
    assert rows[1]["enabled"] is False
    assert _fake_env.await_count == 1
    assert _fake_env.await_args.args[3] is True


async def test_reimport_conflict_skip_and_overwrite(_fake_env, tmp_path):
    kb, _item = await _seed_kb_with_item(user_id="u2")
    job = await create_export_job("u2", kb.id, "archive", {})
    await run_export_job(job["id"])
    src = tmp_path / "uploads" / "kb_exports" / f"{job['id']}.zip"
    dst = tmp_path / "uploads" / "kb_imports" / "uploads" / "imp2.zip"
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_bytes(src.read_bytes())

    # 第一次导入到现有库
    await create_import_job("u2", "a.zip", str(dst), "sha", dst.stat().st_size, job_id="imp2")
    planned = await plan_import("imp2", "u2", target_kb_id=kb.id, mode="auto", conflict_policy="skip")
    assert planned["plan"]["conflicts"] == []
    from repository.kb_transfer_jobs import update_import_job

    await update_import_job("imp2", status="queued", options={**planned["options"], "mode": "auto"})
    first = await run_import_job("imp2")
    assert first["summary"]["created"] == 1

    # 第二次预检应发现 external_id 冲突
    from repository.kb_transfer_jobs import create_import_job as create2

    await create2("u2", "b.zip", str(dst), "sha", dst.stat().st_size, job_id="imp3")
    planned2 = await plan_import("imp3", "u2", target_kb_id=kb.id, mode="auto", conflict_policy="skip")
    assert len(planned2["plan"]["conflicts"]) == 1
    assert planned2["plan"]["conflicts"][0]["reason"] == "external_id"
    await update_import_job("imp3", status="queued", options={**planned2["options"], "mode": "auto", "conflictPolicy": "skip"})
    second = await run_import_job("imp3")
    assert second["status"] == "completed"
    assert second["summary"]["skipped"] == 1 and second["summary"]["created"] == 0

    # overwrite 策略更新既有条目而不是新建
    await create2("u2", "c.zip", str(dst), "sha", dst.stat().st_size, job_id="imp4")
    planned3 = await plan_import("imp4", "u2", target_kb_id=kb.id, mode="auto", conflict_policy="overwrite")
    await update_import_job("imp4", status="queued", options={**planned3["options"], "mode": "auto", "conflictPolicy": "overwrite"})
    third = await run_import_job("imp4")
    assert third["status"] == "completed"
    assert third["summary"]["overwritten"] == 1 and third["summary"]["created"] == 0


async def test_verify_archive_rejects_tampered_checksum_and_traversal(tmp_path):
    path = tmp_path / "bad.zip"
    writer = ArchiveWriter(path)
    w = writer.open_entry("data/knowledge_base.json")
    w.write(b'{"name":"kb"}')
    w.close()
    writer.finalize({"schemaVersion": "1.0.0", "packageType": "ragbase.knowledge-base.archive", "exportId": "e", "exportedAt": "2026-01-01T00:00:00+00:00", "source": {}, "counts": {}, "knowledgeBase": {}, "options": {}, "compatibility": {}, "extensions": {}})
    tampered = tmp_path / "tampered.zip"
    with zipfile.ZipFile(path) as zf, zipfile.ZipFile(tampered, "w") as out:
        for name in zf.namelist():
            data = zf.read(name)
            if name == "data/knowledge_base.json":
                data = b'{"name":"tampered"}'
            out.writestr(name, data)
    with pytest.raises(PackageError):
        verify_archive(tampered)

    trav = tmp_path / "trav.zip"
    with zipfile.ZipFile(trav, "w") as zf:
        zf.writestr("../evil.txt", "x")
    with pytest.raises(PackageError):
        verify_archive(trav)


async def test_cleanup_expired_transfer_jobs_removes_files_and_marks_expired(_fake_env, tmp_path):
    from datetime import UTC, datetime, timedelta

    from kb_package.paths import cleanup_expired_transfer_jobs
    from repository.kb_transfer_jobs import (
        create_export_job,
        create_import_job,
        update_export_job,
        update_import_job,
    )

    past = datetime.now(UTC) - timedelta(hours=1)

    base = tmp_path
    artifact = base / "artifact.zip"
    artifact.write_bytes(b"zip")
    export_job = await create_export_job("u-clean", "kb-clean", "archive", {})
    await update_export_job(
        export_job["id"],
        status="ready",
        expires_at=past,
        artifact_path=str(artifact),
    )

    package = base / "pkg.zip"
    package.write_bytes(b"zip")
    errors = base / "errors.jsonl"
    errors.write_text("{}\n", encoding="utf-8")
    import_job = await create_import_job("u-clean", "pkg.zip", str(package), "sha", 3)
    await update_import_job(
        import_job["id"],
        status="completed",
        expires_at=past,
        errors_path=str(errors),
    )

    active_pkg = base / "active.zip"
    active_pkg.write_bytes(b"zip")
    active_job = await create_import_job("u-clean", "active.zip", str(active_pkg), "sha", 3)
    await update_import_job(active_job["id"], status="queued", expires_at=past)

    result = await cleanup_expired_transfer_jobs()
    assert result == {"exports": 1, "imports": 1}
    assert not artifact.exists()
    assert not package.exists()
    assert not errors.exists()
    assert active_pkg.exists()

    assert (await get_export_job(export_job["id"], "u-clean"))["status"] == "expired"
    assert (await get_import_job(import_job["id"], "u-clean"))["status"] == "expired"
    assert (await get_import_job(active_job["id"], "u-clean"))["status"] == "queued"


def test_transfer_path_helpers_and_expiry():
    from datetime import UTC, datetime, timedelta

    from kb_package.paths import (
        as_aware,
        export_artifact_path,
        import_errors_path,
        import_package_path,
        is_expired,
    )

    assert as_aware(None) is None
    assert as_aware("   ") is None
    aware = as_aware("2026-01-01T00:00:00Z")
    assert aware is not None and aware.tzinfo is not None
    naive = as_aware(datetime(2026, 1, 1))
    assert naive is not None and naive.tzinfo == UTC
    assert is_expired(None) is False
    assert is_expired(datetime.now(UTC) - timedelta(minutes=1)) is True
    assert export_artifact_path("j1").name == "j1.zip"
    assert import_package_path("j2").name == "j2.zip"
    assert import_errors_path("j3").name == "j3.errors.jsonl"
