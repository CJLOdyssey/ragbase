"""归档 ZIP 的安全写入、流式读取与全量校验。"""

from __future__ import annotations

import hashlib
import json
import os
import re
import stat
import tempfile
import zipfile
from collections.abc import Iterable, Iterator
from pathlib import Path
from typing import Any

from kb_package.format import (
    ARCHIVE_OPTIONAL_ENTRIES,
    ARCHIVE_REQUIRED_ENTRIES,
    KB_ARCHIVE_MAX_COMPRESSION_RATIO,
    KB_ARCHIVE_MAX_ENTRIES,
    KB_ARCHIVE_MAX_LINE_BYTES,
    KB_ARCHIVE_MAX_UNCOMPRESSED_BYTES,
    PACKAGE_TYPE_ARCHIVE,
    SCHEMA_VERSION,
    SUPPORTED_MAJOR,
)

_MANIFEST_LIMIT = 2 * 1024 * 1024
_CHECKSUMS_LIMIT = 8 * 1024 * 1024
_SEMVER_RE = re.compile(r"^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:[-+][0-9A-Za-z.-]+)?$")
_HEX_RE = re.compile(r"^[0-9a-f]{64}$")
_ASSET_RE = re.compile(r"^assets/([0-9a-f]{2})/([0-9a-f]{64})$")
_ALLOWED_DATA = {
    "data/knowledge_base.json",
    "data/items.jsonl",
    "data/chunks.jsonl",
    *ARCHIVE_OPTIONAL_ENTRIES,
}


class PackageError(Exception):
    """归档包格式、安全或校验错误；code 供 API/前端稳定识别。"""

    def __init__(self, code: str, message: str, details: dict[str, Any] | None = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.details = details or {}


def _sha256_file(path: Path, chunk_size: int = 1024 * 1024) -> str:
    hasher = hashlib.sha256()
    with path.open("rb") as handle:
        while True:
            block = handle.read(chunk_size)
            if not block:
                break
            hasher.update(block)
    return hasher.hexdigest()


def _validate_member(info: zipfile.ZipInfo) -> None:
    name = info.filename
    if "\x00" in name or "\\" in name:
        raise PackageError("UNSAFE_PATH", f"归档包含非法路径：{name!r}")
    if name.startswith("/") or re.match(r"^[A-Za-z]:", name):
        raise PackageError("UNSAFE_PATH", f"归档包含绝对路径：{name!r}")
    parts = [part for part in name.split("/") if part]
    if any(part in {".", ".."} for part in parts):
        raise PackageError("UNSAFE_PATH", f"归档包含路径穿越：{name!r}")
    mode = (info.external_attr >> 16) & 0xFFFF
    if mode and stat.S_ISLNK(mode):
        raise PackageError("SYMLINK_ENTRY", f"归档包含符号链接：{name!r}")
    if info.flag_bits & 0x1:
        raise PackageError("ENCRYPTED_ENTRY", f"归档包含加密条目：{name!r}")
    if name.endswith("/"):
        return
    if name not in {"manifest.json", "checksums.sha256", *_ALLOWED_DATA} and not _ASSET_RE.match(name):
        raise PackageError("UNKNOWN_ENTRY", f"归档包含未受支持的条目：{name!r}")


def _validate_limits(infos: list[zipfile.ZipInfo]) -> None:
    if len(infos) > KB_ARCHIVE_MAX_ENTRIES:
        raise PackageError(
            "TOO_MANY_ENTRIES",
            f"归档条目数超过上限 {KB_ARCHIVE_MAX_ENTRIES}",
            {"entries": len(infos)},
        )
    total = 0
    for info in infos:
        if info.filename.endswith("/"):
            continue
        total += int(info.file_size or 0)
        if total > KB_ARCHIVE_MAX_UNCOMPRESSED_BYTES:
            raise PackageError(
                "ARCHIVE_TOO_LARGE",
                "归档解压后总大小超过安全上限",
                {"maxBytes": KB_ARCHIVE_MAX_UNCOMPRESSED_BYTES},
            )
        compressed = int(info.compress_size or 0)
        if info.file_size > 1024 * 1024 and compressed > 0:
            ratio = info.file_size / compressed
            if ratio > KB_ARCHIVE_MAX_COMPRESSION_RATIO:
                raise PackageError(
                    "ZIP_BOMB_SUSPECTED",
                    f"条目 {info.filename!r} 压缩比异常（{ratio:.0f}:1）",
                )
        elif compressed == 0 and info.file_size > 1024 * 1024:
            raise PackageError("ZIP_BOMB_SUSPECTED", f"条目 {info.filename!r} 压缩比异常")


def _parse_version(version: Any) -> tuple[int, int, int]:
    if not isinstance(version, str) or not _SEMVER_RE.match(version):
        raise PackageError("INVALID_MANIFEST", "manifest.schemaVersion 不是合法 SemVer")
    major, minor, patch = version.split("-", 1)[0].split("+", 1)[0].split(".")
    return int(major), int(minor), int(patch)


def _parse_checksums(raw: bytes) -> dict[str, str]:
    text = raw.decode("utf-8")
    result: dict[str, str] = {}
    for line_no, line in enumerate(text.splitlines(), start=1):
        if not line.strip():
            continue
        parts = line.split("  ", 1)
        if len(parts) != 2:
            # 兼容 sha256sum 的 "*filename" 二进制标记
            parts = line.split(" *", 1)
        if len(parts) != 2:
            raise PackageError("INVALID_CHECKSUMS", f"checksums.sha256 第 {line_no} 行格式错误")
        digest, name = parts[0].strip().lower(), parts[1].strip()
        if not _HEX_RE.match(digest) or not name:
            raise PackageError("INVALID_CHECKSUMS", f"checksums.sha256 第 {line_no} 行格式错误")
        if name in result:
            raise PackageError("INVALID_CHECKSUMS", f"checksums.sha256 重复条目：{name}")
        result[name] = digest
    return result


def _read_small(zf: zipfile.ZipFile, name: str, limit: int) -> bytes:
    info = zf.getinfo(name)
    if int(info.file_size or 0) > limit:
        raise PackageError("ENTRY_TOO_LARGE", f"条目 {name} 超过大小上限")
    with zf.open(info, "r") as handle:
        data = handle.read(limit + 1)
    if len(data) > limit:
        raise PackageError("ENTRY_TOO_LARGE", f"条目 {name} 超过大小上限")
    return data


def verify_archive(path: str | Path) -> dict[str, Any]:
    """全量校验归档：安全路径、限制、manifest 版本、全部文件校验和。

    返回 {manifest, knowledgeBase, entries, checksums}；任何异常都抛 PackageError。
    """
    archive_path = Path(path)
    if not archive_path.exists():
        raise PackageError("PACKAGE_NOT_FOUND", "归档文件不存在或已被清理")
    try:
        with zipfile.ZipFile(archive_path) as zf:
            infos = zf.infolist()
            if not infos:
                raise PackageError("EMPTY_ARCHIVE", "归档包为空")
            for info in infos:
                _validate_member(info)
            _validate_limits(infos)
            names = {info.filename for info in infos if not info.filename.endswith("/")}
            for required in ARCHIVE_REQUIRED_ENTRIES:
                if required not in names:
                    raise PackageError("MISSING_ENTRY", f"归档缺少必需条目：{required}")

            raw_manifest = _read_small(zf, "manifest.json", _MANIFEST_LIMIT)
            try:
                manifest = json.loads(raw_manifest.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError) as exc:
                raise PackageError("INVALID_MANIFEST", "manifest.json 不是合法 UTF-8 JSON") from exc
            if not isinstance(manifest, dict):
                raise PackageError("INVALID_MANIFEST", "manifest.json 顶层必须是对象")
            version = _parse_version(manifest.get("schemaVersion"))
            if version[0] > SUPPORTED_MAJOR:
                raise PackageError(
                    "UNSUPPORTED_FUTURE_VERSION",
                    f"归档包主版本 {version[0]} 高于当前支持的 {SUPPORTED_MAJOR}，请升级应用后导入",
                )
            package_type = manifest.get("packageType")
            if package_type != PACKAGE_TYPE_ARCHIVE:
                raise PackageError(
                    "NOT_IMPORTABLE",
                    "该导出包不是可回导的完整归档包（原始文件包 / CSV 包仅用于查看与迁移）",
                )
            for key in ("exportId", "knowledgeBase", "counts", "options"):
                if key not in manifest:
                    raise PackageError("INVALID_MANIFEST", f"manifest 缺少字段：{key}")

            checksums = _parse_checksums(
                _read_small(zf, "checksums.sha256", _CHECKSUMS_LIMIT)
            )
            content_names = names - {"checksums.sha256"}
            missing = sorted(content_names - set(checksums))
            extra = sorted(set(checksums) - content_names)
            if missing:
                raise PackageError("CHECKSUM_MISSING", f"以下文件未列入校验清单：{missing[0]}")
            if extra:
                raise PackageError("CHECKSUM_UNKNOWN_FILE", f"校验清单引用不存在的文件：{extra[0]}")

            for info in infos:
                name = info.filename
                if name.endswith("/") or name == "checksums.sha256":
                    continue
                expected = checksums.get(name)
                hasher = hashlib.sha256()
                with zf.open(info, "r") as handle:
                    while True:
                        block = handle.read(1024 * 1024)
                        if not block:
                            break
                        hasher.update(block)
                if hasher.hexdigest() != expected:
                    raise PackageError("CHECKSUM_MISMATCH", f"文件校验失败：{name}")
                asset_match = _ASSET_RE.match(name)
                if asset_match and expected != asset_match.group(2):
                    raise PackageError("ASSET_HASH_MISMATCH", f"资产路径与内容哈希不一致：{name}")

            raw_kb = _read_small(zf, "data/knowledge_base.json", _MANIFEST_LIMIT)
            try:
                knowledge_base = json.loads(raw_kb.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError) as exc:
                raise PackageError("INVALID_PACKAGE", "data/knowledge_base.json 不是合法 JSON") from exc
            if not isinstance(knowledge_base, dict) or not isinstance(knowledge_base.get("name"), str):
                raise PackageError("INVALID_PACKAGE", "data/knowledge_base.json 缺少知识库名称")
            return {
                "manifest": manifest,
                "knowledgeBase": knowledge_base,
                "entries": sorted(names),
                "checksums": checksums,
            }
    except zipfile.BadZipFile as exc:
        raise PackageError("INVALID_ZIP", "文件不是有效的 ZIP 归档") from exc


def iter_jsonl(
    path: str | Path, entry: str, *, verify_checksum: str | None = None
) -> Iterator[dict[str, Any]]:
    """流式读取 JSONL 条目；可选同步计算 SHA-256 供导入二次复核。"""
    hasher = hashlib.sha256() if verify_checksum else None
    try:
        with zipfile.ZipFile(path) as zf:
            info = zf.getinfo(entry)
            with zf.open(info, "r") as raw:
                buffer = bytearray()
                while True:
                    block = raw.read(64 * 1024)
                    if not block:
                        break
                    if hasher is not None:
                        hasher.update(block)
                    buffer.extend(block)
                    while True:
                        newline = buffer.find(b"\n")
                        if newline < 0:
                            if len(buffer) > KB_ARCHIVE_MAX_LINE_BYTES:
                                raise PackageError("LINE_TOO_LARGE", f"{entry} 存在超长行")
                            break
                        line = bytes(buffer[:newline])
                        del buffer[: newline + 1]
                        if not line.strip():
                            continue
                        try:
                            obj = json.loads(line.decode("utf-8"))
                        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
                            raise PackageError("INVALID_JSONL", f"{entry} 存在非法 JSON 行") from exc
                        if not isinstance(obj, dict):
                            raise PackageError("INVALID_JSONL", f"{entry} 每行必须是对象")
                        yield obj
                if buffer.strip():
                    try:
                        obj = json.loads(bytes(buffer).decode("utf-8"))
                    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
                        raise PackageError("INVALID_JSONL", f"{entry} 末尾存在非法 JSON") from exc
                    if not isinstance(obj, dict):
                        raise PackageError("INVALID_JSONL", f"{entry} 每行必须是对象")
                    yield obj
        if hasher is not None and verify_checksum and hasher.hexdigest() != verify_checksum:
            raise PackageError("CHECKSUM_MISMATCH", f"文件校验失败：{entry}")
    except KeyError as exc:
        raise PackageError("MISSING_ENTRY", f"归档缺少条目：{entry}") from exc


def read_entry_bytes(path: str | Path, entry: str, *, limit: int = 10 * 1024 * 1024) -> bytes:
    with zipfile.ZipFile(path) as zf:
        info = zf.getinfo(entry)
        if int(info.file_size or 0) > limit:
            raise PackageError("ENTRY_TOO_LARGE", f"条目 {entry} 超过大小上限")
        with zf.open(info, "r") as handle:
            return handle.read(limit + 1)


def extract_entry_to_path(
    path: str | Path, entry: str, dest: Path, *, expected_sha256: str | None = None
) -> tuple[int, str]:
    """流式解压单个资产到目标路径，返回 (字节数, sha256)。"""
    digest = hashlib.sha256()
    size = 0
    with zipfile.ZipFile(path) as zf:
        info = zf.getinfo(entry)
        with zf.open(info, "r") as src, dest.open("wb") as dst:
            while True:
                block = src.read(1024 * 1024)
                if not block:
                    break
                size += len(block)
                if size > KB_ARCHIVE_MAX_UNCOMPRESSED_BYTES:
                    raise PackageError("ARCHIVE_TOO_LARGE", "资产解压超过大小上限")
                digest.update(block)
                dst.write(block)
    actual = digest.hexdigest()
    if expected_sha256 and actual != expected_sha256:
        dest.unlink(missing_ok=True)
        raise PackageError("ASSET_HASH_MISMATCH", f"资产校验失败：{entry}")
    return size, actual


class ArchiveEntryWriter:
    """单个 ZIP 条目的流式字节写入句柄。

    Python 的 zipfile 同一时刻只允许一个写入句柄，而导出器会同时写
    items.jsonl / chunks.jsonl / qa.jsonl。因此先流式落到临时文件，
    关闭时再整体流式写入 ZIP，既支持大文件又允许多条目并行写。
    """

    def __init__(self, writer: ArchiveWriter, name: str):
        self.name = name
        self._writer = writer
        fd, tmp_name = tempfile.mkstemp(
            prefix="entry.", suffix=".tmp", dir=str(writer.final_path.parent)
        )
        self._tmp_path = Path(tmp_name)
        self._raw: Any = os.fdopen(fd, "wb")
        self._hasher = hashlib.sha256()
        self._closed = False
        writer._open_entries.add(self)

    def write(self, data: bytes) -> None:
        if self._closed:
            raise ValueError("entry writer already closed")
        self._raw.write(data)
        self._hasher.update(data)

    def write_text(self, text: str) -> None:
        self.write(text.encode("utf-8"))

    def _cleanup_tmp(self) -> None:
        if self._raw is not None and not self._raw.closed:
            self._raw.close()
        self._tmp_path.unlink(missing_ok=True)

    def close(self) -> None:
        if self._closed:
            return
        self._closed = True
        self._raw.close()
        try:
            self._writer._commit_entry(self.name, self._tmp_path, self._hasher.hexdigest())
        finally:
            self._tmp_path.unlink(missing_ok=True)
            self._writer._open_entries.discard(self)

    def discard(self) -> None:
        if not self._closed:
            self._closed = True
            self._cleanup_tmp()
        self._writer._open_entries.discard(self)

    def __enter__(self) -> ArchiveEntryWriter:
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        if exc_type is None:
            self.close()
        else:
            self.discard()


class ArchiveWriter:
    """流式 ZIP 写入器：边写边计算校验和，失败自动清理半成品。"""

    def __init__(self, final_path: Path):
        self.final_path = final_path
        self.final_path.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp_name = tempfile.mkstemp(
            prefix=f".{final_path.stem}.", suffix=".part", dir=str(final_path.parent)
        )
        os.close(fd)
        self.temp_path = Path(tmp_name)
        self._checksums: dict[str, str] = {}
        self._zf = zipfile.ZipFile(
            self.temp_path,
            "w",
            allowZip64=True,
            compression=zipfile.ZIP_DEFLATED,
            compresslevel=1,
        )
        self._closed = False
        self._open_entries: set[ArchiveEntryWriter] = set()

    def open_entry(self, name: str) -> ArchiveEntryWriter:
        return ArchiveEntryWriter(self, name)

    def _commit_entry(self, name: str, tmp_path: Path, digest: str) -> None:
        """把已写完的临时条目流式写入 ZIP，并登记校验和。"""
        with self._zf.open(name, "w", force_zip64=True) as raw, tmp_path.open("rb") as src:
            while True:
                block = src.read(1024 * 1024)
                if not block:
                    break
                raw.write(block)
        self._checksums[name] = digest

    def add_bytes(self, name: str, data: bytes) -> None:
        self._zf.writestr(name, data)
        self._checksums[name] = hashlib.sha256(data).hexdigest()

    def add_json(self, name: str, value: Any) -> None:
        payload = json.dumps(value, ensure_ascii=False, indent=2).encode("utf-8")
        self.add_bytes(name, payload)

    def add_jsonl(self, name: str, rows: Iterable[dict[str, Any]]) -> None:
        hasher = hashlib.sha256()
        with self._zf.open(name, "w", force_zip64=True) as raw:
            for row in rows:
                data = (json.dumps(row, ensure_ascii=False, default=str) + "\n").encode("utf-8")
                raw.write(data)
                hasher.update(data)
        self._checksums[name] = hasher.hexdigest()

    def add_text(self, name: str, text: str) -> None:
        self.add_bytes(name, text.encode("utf-8"))

    def add_file(self, name: str, source_path: Path) -> str:
        """流式写入外部文件，返回其 SHA-256。"""
        hasher = hashlib.sha256()
        with self._zf.open(name, "w", force_zip64=True) as raw, source_path.open("rb") as src:
            while True:
                block = src.read(1024 * 1024)
                if not block:
                    break
                hasher.update(block)
                raw.write(block)
        digest = hasher.hexdigest()
        self._checksums[name] = digest
        return digest

    def finalize(self, manifest: dict[str, Any]) -> str:
        """写入 manifest 与 checksums 后原子落盘，返回最终压缩包 SHA-256。"""
        if self._open_entries:
            raise PackageError("OPEN_ENTRIES", "仍有未关闭的归档条目句柄，无法完成打包")
        self.add_json("manifest.json", manifest)
        lines = "".join(
            f"{digest}  {name}\n" for name, digest in sorted(self._checksums.items())
        )
        self._zf.writestr("checksums.sha256", lines.encode("utf-8"))
        self._zf.close()
        self._closed = True
        os.replace(self.temp_path, self.final_path)
        return _sha256_file(self.final_path)

    def abort(self) -> None:
        for entry in list(self._open_entries):
            entry.discard()
        if not self._closed:
            import contextlib

            with contextlib.suppress(Exception):
                self._zf.close()
            self._closed = True
        self.temp_path.unlink(missing_ok=True)

    def __enter__(self) -> ArchiveWriter:
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        if exc_type is not None:
            self.abort()
            return
        if not self._closed:
            # 调用方忘记 finalize 时也清理半成品，绝不留下看似完整的包。
            self.abort()


__all__ = [
    "ArchiveWriter",
    "PackageError",
    "SCHEMA_VERSION",
    "extract_entry_to_path",
    "iter_jsonl",
    "read_entry_bytes",
    "verify_archive",
]
