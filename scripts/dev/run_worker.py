"""Celery worker 启动器（先套 run_api.py 的 WMI 绕过补丁）。

本机 winmgmt 仓库异常时 ``platform.uname()/machine()`` 会永久挂起，
直接跑 ``celery.exe`` 或 ``python -m celery`` 会在 import 阶段静默卡死（无任何输出）。
这里复用 ``run_api.py`` 的 ``apply_wmi_workaround()``，再进 celery 的 CLI 入口。

用法::

    .venv\\Scripts\\python.exe scripts\\dev\\run_worker.py            # 默认 worker 配置
    .venv\\Scripts\\python.exe scripts\\dev\\run_worker.py -l debug  # 透传 celery 参数
"""

from __future__ import annotations

import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(ROOT, "scripts", "dev"))

from run_api import apply_wmi_workaround  # noqa: E402

apply_wmi_workaround()

sys.path.insert(0, os.path.join(ROOT, "backend", "src"))
os.chdir(ROOT)

from celery.__main__ import main as celery_main  # noqa: E402

if len(sys.argv) < 2:
    # 没透传参数时用默认 worker 配置（Windows 必须 --pool solo）
    sys.argv += ["-A", "broker", "worker", "-l", "info", "--pool", "solo", "--concurrency", "1"]

raise SystemExit(celery_main())
