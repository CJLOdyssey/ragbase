"""归档包的边界校验与写入器生命周期用例。"""

from __future__ import annotations

import hashlib
import json
import zipfile
from pathlib import Path

import pytest
from kb_package import archive
from kb_package.archive import (
    ArchiveWriter,
    PackageError,
    _parse_checksums,
    _parse_version,
    _read_small,
    _validate_limits,
    _validate_member,
    extract_entry_to_path,
    iter_jsonl,
    read_entry_bytes,
    verify_archive,
)


def _info(name: str, *, size: int = 0, compressed: int = 0, mode: int = 0, encrypted: bool = False) -> zipfile.ZipInfo:
    info = zipfile.ZipInfo(name)
    info.file_size = size
    info.compress_size = compressed
    info.external_attr = mode << 16
    if encrypted:
        info.flag_bits |= 0x1
    return info


def _make_zip(path: Path, entries: dict[str, bytes], *, compression: int = zipfile.ZIP_STORED) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(path, "w", compression=compression) as zf:
        for name, data in entries.items():
            zf.writestr(name, data)
    return path


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _valid_archive(tmp_path: Path, *, mutate: dict[str, bytes | None] | None = None) -> Path:
    kb = json.dumps({"name": "测试库"}, ensure_ascii=False).encode("utf-8")
    items = b""
    chunks = b""
    manifest = json.dumps(
        {
            "schemaVersion": "1.0.0",
            "packageType": "ragbase.knowledge-base.archive",
            "exportId": "e1",
            "knowledgeBase": {"name": "测试库"},
            "counts": {},
            "options": {},
        },
        ensure_ascii=False,
    ).encode("utf-8")
    entries = {
        "manifest.json": manifest,
        "data/knowledge_base.json": kb,
        "data/items.jsonl": items,
        "data/chunks.jsonl": chunks,
        "checksums.sha256": (
            f"{_sha(manifest)}  manifest.json\n{_sha(kb)}  data/knowledge_base.json\n"
            f"{_sha(items)}  data/items.jsonl\n{_sha(chunks)}  data/chunks.jsonl\n"
        ).encode(),
    }
    if mutate:
        for key, value in mutate.items():
            if value is None:
                entries.pop(key, None)
            else:
                entries[key] = value
    entries["checksums.sha256"] = "".join(
        f"{_sha(data)}  {name}\n"
        for name, data in sorted(entries.items())
        if name != "checksums.sha256"
    ).encode("utf-8")
    return _make_zip(tmp_path / "archive.zip", entries)


def test_validate_member_rejects_unsafe_entries():
    with pytest.raises(PackageError) as exc:
        _validate_member(_info("bad\\name"))
    assert exc.value.code == "UNSAFE_PATH"
    for name in ("/abs", "C:/drive", "../up", "a/./b"):
        with pytest.raises(PackageError) as exc:
            _validate_member(_info(name))
        assert exc.value.code == "UNSAFE_PATH"
    with pytest.raises(PackageError) as exc:
        _validate_member(_info("link", mode=0o120777))
    assert exc.value.code == "SYMLINK_ENTRY"
    with pytest.raises(PackageError) as exc:
        _validate_member(_info("secret.txt", encrypted=True))
    assert exc.value.code == "ENCRYPTED_ENTRY"
    with pytest.raises(PackageError) as exc:
        _validate_member(_info("unknown.txt"))
    assert exc.value.code == "UNKNOWN_ENTRY"
    _validate_member(_info("data/"))


def test_validate_limits_rejects_oversized_and_bombs(monkeypatch):
    monkeypatch.setattr(archive, "KB_ARCHIVE_MAX_ENTRIES", 1)
    with pytest.raises(PackageError) as exc:
        _validate_limits([_info("a"), _info("b")])
    assert exc.value.code == "TOO_MANY_ENTRIES"

    monkeypatch.setattr(archive, "KB_ARCHIVE_MAX_ENTRIES", 100)
    monkeypatch.setattr(archive, "KB_ARCHIVE_MAX_UNCOMPRESSED_BYTES", 10)
    with pytest.raises(PackageError) as exc:
        _validate_limits([_info("a", size=11)])
    assert exc.value.code == "ARCHIVE_TOO_LARGE"

    monkeypatch.setattr(archive, "KB_ARCHIVE_MAX_UNCOMPRESSED_BYTES", 100 * 1024 * 1024)
    monkeypatch.setattr(archive, "KB_ARCHIVE_MAX_COMPRESSION_RATIO", 10)
    with pytest.raises(PackageError) as exc:
        _validate_limits([_info("a", size=2 * 1024 * 1024, compressed=1)])
    assert exc.value.code == "ZIP_BOMB_SUSPECTED"
    with pytest.raises(PackageError) as exc:
        _validate_limits([_info("a", size=2 * 1024 * 1024, compressed=0)])
    assert exc.value.code == "ZIP_BOMB_SUSPECTED"


def test_parse_checksums_and_version_errors():
    with pytest.raises(PackageError) as exc:
        _parse_checksums(b"not-a-checksum-line\n")
    assert exc.value.code == "INVALID_CHECKSUMS"
    with pytest.raises(PackageError) as exc:
        _parse_checksums(b"zz  a.txt\n")
    assert exc.value.code == "INVALID_CHECKSUMS"
    line = f"{'a' * 64}  a.txt\n"
    with pytest.raises(PackageError) as exc:
        _parse_checksums((line + line).encode())
    assert exc.value.code == "INVALID_CHECKSUMS"
    with pytest.raises(PackageError) as exc:
        _parse_version("bad")
    assert exc.value.code == "INVALID_MANIFEST"


def test_read_small_rejects_oversized_entry(tmp_path):
    path = _make_zip(tmp_path / "big.zip", {"a.txt": b"0123456789"})
    with zipfile.ZipFile(path) as zf:
        with pytest.raises(PackageError) as exc:
            _read_small(zf, "a.txt", 5)
        assert exc.value.code == "ENTRY_TOO_LARGE"
        assert _read_small(zf, "a.txt", 10) == b"0123456789"


def test_verify_archive_error_branches(tmp_path):
    with pytest.raises(PackageError) as exc:
        verify_archive(tmp_path / "missing.zip")
    assert exc.value.code == "PACKAGE_NOT_FOUND"

    empty = _make_zip(tmp_path / "empty.zip", {})
    with pytest.raises(PackageError) as exc:
        verify_archive(empty)
    assert exc.value.code == "EMPTY_ARCHIVE"

    missing = _make_zip(tmp_path / "missing-entry.zip", {"manifest.json": b"{}"})
    with pytest.raises(PackageError) as exc:
        verify_archive(missing)
    assert exc.value.code == "MISSING_ENTRY"

    required = [
        "manifest.json",
        "checksums.sha256",
        "data/knowledge_base.json",
        "data/items.jsonl",
        "data/chunks.jsonl",
    ]
    bad = _make_zip(
        tmp_path / "bad-manifest.zip",
        {**{k: b"not-json" for k in required}},
    )
    with pytest.raises(PackageError) as exc:
        verify_archive(bad)
    assert exc.value.code == "INVALID_MANIFEST"

    for payload, code in [
        (b"[]", "INVALID_MANIFEST"),
        (json.dumps({"schemaVersion": "99.0.0"}).encode(), "UNSUPPORTED_FUTURE_VERSION"),
        (json.dumps({"schemaVersion": "1.0.0"}).encode(), "NOT_IMPORTABLE"),
        (json.dumps({"schemaVersion": "1.0.0", "packageType": "ragbase.knowledge-base.archive"}).encode(), "INVALID_MANIFEST"),
    ]:
        with pytest.raises(PackageError) as exc:
            verify_archive(_valid_archive(tmp_path / "x", mutate={"manifest.json": payload}))
        assert exc.value.code == code, payload

    # checksums 缺失与未登记文件
    manifest = _valid_manifest()
    kb = b'{"name":"ok"}'
    with pytest.raises(PackageError) as exc:
        verify_archive(
            _make_zip(
                tmp_path / "missing-cs.zip",
                {
                    "manifest.json": manifest,
                    "data/knowledge_base.json": kb,
                    "data/items.jsonl": b"",
                    "data/chunks.jsonl": b"",
                    "checksums.sha256": f"{_sha(manifest)}  manifest.json\n".encode(),
                },
            )
        )
    assert exc.value.code == "CHECKSUM_MISSING"
    with pytest.raises(PackageError) as exc:
        verify_archive(
            _make_zip(
                tmp_path / "extra-cs.zip",
                {
                    "manifest.json": manifest,
                    "data/knowledge_base.json": kb,
                    "data/items.jsonl": b"",
                    "data/chunks.jsonl": b"",
                    "checksums.sha256": (
                        f"{_sha(manifest)}  manifest.json\n"
                        f"{_sha(kb)}  data/knowledge_base.json\n"
                        f"{_sha(b'')}  data/items.jsonl\n{_sha(b'')}  data/chunks.jsonl\n"
                        f"{'0' * 64}  extra.txt\n"
                    ).encode(),
                },
            )
        )
    assert exc.value.code == "CHECKSUM_UNKNOWN_FILE"
    with pytest.raises(PackageError) as exc:
        verify_archive(
            _make_zip(
                tmp_path / "mismatch.zip",
                {
                    "manifest.json": manifest,
                    "data/knowledge_base.json": kb,
                    "data/items.jsonl": b"",
                    "data/chunks.jsonl": b"",
                    "checksums.sha256": (
                        f"{_sha(manifest)}  manifest.json\n"
                        f"{'0' * 64}  data/knowledge_base.json\n"
                        f"{_sha(b'')}  data/items.jsonl\n{_sha(b'')}  data/chunks.jsonl\n"
                    ).encode(),
                },
            )
        )
    assert exc.value.code == "CHECKSUM_MISMATCH"

    asset_data = b"asset"
    wrong_asset_name = f"assets/ab/{'0' * 64}"
    with pytest.raises(PackageError) as exc:
        verify_archive(
            _make_zip(
                tmp_path / "asset.zip",
                {
                    "manifest.json": manifest,
                    "data/knowledge_base.json": kb,
                    "data/items.jsonl": b"",
                    "data/chunks.jsonl": b"",
                    wrong_asset_name: asset_data,
                    "checksums.sha256": (
                        f"{_sha(manifest)}  manifest.json\n"
                        f"{_sha(kb)}  data/knowledge_base.json\n"
                        f"{_sha(b'')}  data/items.jsonl\n{_sha(b'')}  data/chunks.jsonl\n"
                        f"{_sha(asset_data)}  {wrong_asset_name}\n"
                    ).encode(),
                },
            )
        )
    assert exc.value.code == "ASSET_HASH_MISMATCH"

    for kb_payload, code in [(b"not-json", "INVALID_PACKAGE"), (b"[]", "INVALID_PACKAGE")]:
        with pytest.raises(PackageError) as exc:
            verify_archive(_valid_archive(tmp_path / "badkb", mutate={"data/knowledge_base.json": kb_payload}))
        assert exc.value.code == code


def _valid_manifest() -> bytes:
    return json.dumps(
        {
            "schemaVersion": "1.0.0",
            "packageType": "ragbase.knowledge-base.archive",
            "exportId": "e1",
            "knowledgeBase": {"name": "测试库"},
            "counts": {},
            "options": {},
        },
        ensure_ascii=False,
    ).encode("utf-8")


def test_iter_jsonl_error_branches(tmp_path, monkeypatch):
    path = _make_zip(
        tmp_path / "lines.zip",
        {"bad.jsonl": b"{bad}\n", "obj.jsonl": b'{"a":1}\n\n', "tail.jsonl": b'{"a":1}', "scalar.jsonl": b"[]\n"},
    )
    with pytest.raises(PackageError) as exc:
        list(iter_jsonl(path, "bad.jsonl"))
    assert exc.value.code == "INVALID_JSONL"
    with pytest.raises(PackageError) as exc:
        list(iter_jsonl(path, "scalar.jsonl"))
    assert exc.value.code == "INVALID_JSONL"
    assert list(iter_jsonl(path, "obj.jsonl")) == [{"a": 1}]
    assert list(iter_jsonl(path, "tail.jsonl")) == [{"a": 1}]
    with pytest.raises(PackageError) as exc:
        list(iter_jsonl(path, "missing.jsonl"))
    assert exc.value.code == "MISSING_ENTRY"
    with pytest.raises(PackageError) as exc:
        list(iter_jsonl(path, "tail.jsonl", verify_checksum="0" * 64))
    assert exc.value.code == "CHECKSUM_MISMATCH"
    with pytest.raises(PackageError) as exc:
        list(iter_jsonl(path, "bad-tail.jsonl"))
    assert exc.value.code == "MISSING_ENTRY" or exc.value.code == "INVALID_JSONL"

    big = _make_zip(tmp_path / "bigline.zip", {"long.jsonl": b"x" * 40})
    monkeypatch.setattr(archive, "KB_ARCHIVE_MAX_LINE_BYTES", 10)
    with pytest.raises(PackageError) as exc:
        list(iter_jsonl(big, "long.jsonl"))
    assert exc.value.code == "LINE_TOO_LARGE"

    nonobj_tail = _make_zip(tmp_path / "tailobj.zip", {"tail.jsonl": b"[]"})
    with pytest.raises(PackageError) as exc:
        list(iter_jsonl(nonobj_tail, "tail.jsonl"))
    assert exc.value.code == "INVALID_JSONL"

    bad_tail = _make_zip(tmp_path / "badtail.zip", {"tail.jsonl": b"{bad"})
    with pytest.raises(PackageError) as exc:
        list(iter_jsonl(bad_tail, "tail.jsonl"))
    assert exc.value.code == "INVALID_JSONL"


def test_entry_helpers_and_writer_lifecycle(tmp_path, monkeypatch):
    payload = b"hello"
    path = _make_zip(tmp_path / "entry.zip", {"a.txt": payload})
    with pytest.raises(PackageError) as exc:
        read_entry_bytes(path, "a.txt", limit=2)
    assert exc.value.code == "ENTRY_TOO_LARGE"

    dest = tmp_path / "out.txt"
    with pytest.raises(PackageError) as exc:
        extract_entry_to_path(path, "a.txt", dest, expected_sha256="0" * 64)
    assert exc.value.code == "ASSET_HASH_MISMATCH"
    assert not dest.exists()
    size, digest = extract_entry_to_path(path, "a.txt", dest)
    assert (size, digest) == (5, _sha(payload))
    monkeypatch.setattr(archive, "KB_ARCHIVE_MAX_UNCOMPRESSED_BYTES", 2)
    with pytest.raises(PackageError) as exc:
        extract_entry_to_path(path, "a.txt", dest)
    assert exc.value.code == "ARCHIVE_TOO_LARGE"

    final = tmp_path / "out.zip"
    writer = ArchiveWriter(final)
    entry = writer.open_entry("entry.jsonl")
    entry.write_text('{"a":1}\n')
    with pytest.raises(PackageError) as exc:
        writer.finalize({"schemaVersion": "1.0.0"})
    assert exc.value.code == "OPEN_ENTRIES"
    entry.close()
    entry.close()
    with pytest.raises(ValueError):
        entry.write(b"x")
    entry.discard()
    writer.add_file("file.txt", tmp_path / "out.txt")
    writer.add_jsonl("rows.jsonl", [{"a": 1}])
    writer.finalize({"schemaVersion": "1.0.0"})
    assert final.exists()

    with pytest.raises(RuntimeError):
        with ArchiveWriter(tmp_path / "aborted.zip") as w:
            e = w.open_entry("x.txt")
            e.write_text("x")
            raise RuntimeError("boom")
    assert not (tmp_path / "aborted.zip").exists()

    # 未 finalize 时退出上下文也应清理半成品
    with ArchiveWriter(tmp_path / "unfinished.zip") as w:
        w.add_text("x.txt", "x")
    assert not (tmp_path / "unfinished.zip").exists()

    aborted = ArchiveWriter(tmp_path / "discard.zip")
    aborted.open_entry("x.txt").write_text("x")
    aborted.abort()
    aborted.abort()
    assert not (tmp_path / "discard.zip").exists()
