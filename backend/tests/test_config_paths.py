"""校验 pyproject 中声明的路径仍真实存在，防止配置随目录重构腐化。"""

from __future__ import annotations

import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def _load_pyproject() -> dict:
    with (ROOT / "pyproject.toml").open("rb") as fh:
        return tomllib.load(fh)


def _path_exists(entry: str) -> bool:
    """目录、文件与 glob 均按仓库根目录解析。"""
    cleaned = entry.rstrip("/")
    if any(ch in cleaned for ch in "*?["):
        return any(ROOT.glob(cleaned))
    return (ROOT / cleaned).exists()


def test_mypy_exclude_paths_exist() -> None:
    entries = _load_pyproject()["tool"]["mypy"]["exclude"]
    missing = [e for e in entries if not _path_exists(e)]
    assert not missing, f"mypy exclude 指向不存在的路径: {missing}"


def test_coverage_omit_paths_exist() -> None:
    entries = _load_pyproject()["tool"]["coverage"]["run"]["omit"]
    missing = [e for e in entries if not _path_exists(e)]
    assert not missing, f"coverage omit 指向不存在的路径: {missing}"


def test_ruff_per_file_ignores_exist() -> None:
    entries = _load_pyproject()["tool"]["ruff"]["lint"]["per-file-ignores"]
    missing = [e for e in entries if not _path_exists(e)]
    assert not missing, f"ruff per-file-ignores 指向不存在的路径: {missing}"
