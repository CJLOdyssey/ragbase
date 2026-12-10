"""验证数据库迁移链恰好到达一个 head。"""

import os
import subprocess
import sys
from pathlib import Path

import pytest

pytestmark = pytest.mark.integration

# alembic.ini 在仓库根目录，script_location 用 %(here)s 定位。
# 若沿用调用方 cwd（如 backend/）会报 "No 'script_location' key found"，
# 所以这里固定到仓库根目录执行，不受 pytest 启动位置影响。
REPO_ROOT = Path(__file__).resolve().parents[3]


@pytest.mark.skipif(
    not os.environ.get("DATABASE_URL"),
    reason="DATABASE_URL not set",
)
def test_migration_single_head():
    """``alembic heads`` 必须成功且恰好输出一个 (head) 修订 —— 多 head 即分叉。"""
    result = subprocess.run(
        [sys.executable, "-m", "alembic", "heads"],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        env={**os.environ, "PYTHONPATH": str(REPO_ROOT)},
    )
    assert result.returncode == 0, f"alembic heads failed: {result.stderr}"

    heads = [line for line in result.stdout.splitlines() if "(head)" in line]
    assert len(heads) == 1, f"expected exactly one head, got {len(heads)}: {result.stdout}"
