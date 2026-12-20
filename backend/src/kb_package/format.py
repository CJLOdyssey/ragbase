"""知识库归档包契约常量。"""

from __future__ import annotations

import os

SCHEMA_VERSION = "1.0.0"
SUPPORTED_MAJOR = 1
PACKAGE_TYPE_ARCHIVE = "ragbase.knowledge-base.archive"
PACKAGE_TYPE_ORIGINALS = "ragbase.knowledge-base.originals"
PACKAGE_TYPE_CSV = "ragbase.knowledge-base.csv"

PRESET_ARCHIVE = "archive"
PRESET_ORIGINALS = "originals"
PRESET_CSV = "csv"
EXPORT_PRESETS = {PRESET_ARCHIVE, PRESET_ORIGINALS, PRESET_CSV}

EXPORT_TTL_HOURS = max(1, int(os.environ.get("KB_EXPORT_TTL_HOURS", "24")))
IMPORT_TTL_HOURS = max(1, int(os.environ.get("KB_IMPORT_TTL_HOURS", "48")))
KB_IMPORT_MAX_ARCHIVE_BYTES = max(
    1024 * 1024, int(os.environ.get("KB_IMPORT_MAX_ARCHIVE_BYTES", str(512 * 1024 * 1024)))
)
KB_ARCHIVE_MAX_ENTRIES = max(1000, int(os.environ.get("KB_ARCHIVE_MAX_ENTRIES", "200000")))
KB_ARCHIVE_MAX_UNCOMPRESSED_BYTES = max(
    64 * 1024 * 1024,
    int(os.environ.get("KB_ARCHIVE_MAX_UNCOMPRESSED_BYTES", str(5 * 1024 * 1024 * 1024))),
)
KB_ARCHIVE_MAX_COMPRESSION_RATIO = max(
    20, int(os.environ.get("KB_ARCHIVE_MAX_COMPRESSION_RATIO", "500"))
)
KB_ARCHIVE_MAX_LINE_BYTES = 2 * 1024 * 1024

ARCHIVE_REQUIRED_ENTRIES = (
    "manifest.json",
    "checksums.sha256",
    "data/knowledge_base.json",
    "data/items.jsonl",
    "data/chunks.jsonl",
)
ARCHIVE_OPTIONAL_ENTRIES = ("data/qa.jsonl",)

EXPORT_STATUSES = ("queued", "running", "ready", "expired", "failed", "cancelled")
IMPORT_STATUSES = (
    "uploaded",
    "preflighting",
    "planned",
    "queued",
    "importing",
    "reindexing",
    "completed",
    "partial_failed",
    "failed",
    "cancelled",
    "expired",
)
IMPORT_ACTIVE_STATUSES = frozenset({"queued", "importing", "reindexing"})
IMPORT_TERMINAL_STATUSES = frozenset({"completed", "partial_failed", "failed", "cancelled", "expired"})
