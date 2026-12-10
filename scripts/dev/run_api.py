"""RagBase 后端启动器（含 WMI 故障绕过）。

背景
----
本机 ``winmgmt`` 的 WMI 仓库当前异常：``Get-CimInstance Win32_OperatingSystem``
超时无返回，Python 的 ``platform.uname()``（内部走 ``_wmi.exec_query``）同样永久挂起。
``sqlalchemy`` 在 import 阶段会调用 ``platform.machine()``，于是 ``import core.app``
被卡死，后端无法启动。

策略
----
在导入 ``uvicorn`` / ``core.app`` 之前，把 ``platform`` 里三个依赖 WMI 的函数
（``uname`` / ``machine`` / ``processor``）替换为读取环境变量的轻量实现。
仅在本机 WMI 故障期间作为兜底，不修改任何业务代码。

开关
----
- ``RAGBASE_WMI_WORKAROUND=0``：关闭绕过，恢复原生 platform 行为。
- 其余情况（含未设置）默认开启。

用法
----
    .venv\\Scripts\\python.exe scripts\\dev\\run_api.py [--host 127.0.0.1] [--port 8081]
"""

from __future__ import annotations

import argparse
import os
import sys

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC_DIR = os.path.join(PROJECT_ROOT, "backend", "src")


def apply_wmi_workaround() -> bool:
    """把 platform 的 WMI 依赖替换掉，返回是否实际生效。"""
    if os.name != "nt":
        return False
    if os.environ.get("RAGBASE_WMI_WORKAROUND", "1") == "0":
        return False

    import platform

    uname_result = platform.uname_result

    # 注意：platform.release()/version() 内部会回调 uname()，patch 后会造成无限递归，
    # 因此这里只取 sys.getwindowsversion()，完全不碰 platform 自身的函数。
    win_ver = sys.getwindowsversion()
    version_str = f"{win_ver.major}.{win_ver.minor}.{win_ver.build}"
    release_str = "10" if win_ver.major == 10 else str(win_ver.major)

    def _fast_uname() -> "platform.uname_result":
        arch = os.environ.get("PROCESSOR_ARCHITECTURE", "AMD64")
        # 3.12 的 uname_result 只接受 5 个位置字段，processor 由基类属性推导
        return uname_result(
            "Windows",
            os.environ.get("COMPUTERNAME", "localhost"),
            release_str,
            version_str,
            arch,
        )

    platform.uname = _fast_uname  # type: ignore[assignment]
    platform.machine = lambda: _fast_uname().machine  # type: ignore[assignment]
    platform.processor = lambda: os.environ.get("PROCESSOR_IDENTIFIER", "x86_64")  # type: ignore[assignment]

    # platform.platform() / platform.win32_ver() / _Processor 走 platform._wmi_query，
    # 不经过上面三个函数。让它直接抛 OSError —— platform 内部这几处都有
    # `except OSError` 兜底（会退回 sys.getwindowsversion / 环境变量），
    # 因此既能跳过挂起的 WMI，又不会破坏 platform 的返回值形状。
    if hasattr(platform, "_wmi_query"):

        def _disabled_wmi_query(*args: object, **kwargs: object) -> object:
            raise OSError("WMI disabled by RAGBASE_WMI_WORKAROUND")

        platform._wmi_query = _disabled_wmi_query  # type: ignore[assignment]
    return True


def main() -> int:
    parser = argparse.ArgumentParser(description="启动 RagBase 后端 API")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8081)
    parser.add_argument("--log-level", default="info")
    args = parser.parse_args()

    if os.environ.get("RAGBASE_DEBUG_STACKS") == "1":
        # 启动卡死排查：每 20s 把当前栈打到 stderr，终止后停止。
        import faulthandler

        faulthandler.dump_traceback_later(20, repeat=True)
        print("[run_api] faulthandler 已启用（每 20s dump 调用栈）", flush=True)

    patched = apply_wmi_workaround()
    if patched:
        print("[run_api] WMI workaround 已启用（platform.uname/machine/processor 走环境变量）", flush=True)

    if SRC_DIR not in sys.path:
        sys.path.insert(0, SRC_DIR)
    os.chdir(PROJECT_ROOT)

    import uvicorn

    uvicorn.run("core.app:app", host=args.host, port=args.port, log_level=args.log_level)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
