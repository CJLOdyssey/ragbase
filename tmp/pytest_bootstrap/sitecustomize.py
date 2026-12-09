"""Local test bootstrap: avoid WMI queries that hang on this Windows host.

SQLAlchemy's ``platform.machine()`` call reaches WMI (``Win32_Processor``) at
import time.  On this machine the WMI query blocks for minutes (the same issue
also makes ``Get-CimInstance`` hang), so pytest never reaches collection.
This module is auto-imported by Python from ``PYTHONPATH`` and replaces the
two WMI-backed platform helpers with cheap environment-based values used only
for test runs.
"""

import os
import platform


def _machine() -> str:
    return os.environ.get("PROCESSOR_ARCHITECTURE", "AMD64")


def _processor(*args, **kwargs) -> str:
    return os.environ.get("PROCESSOR_IDENTIFIER", "Test CPU")


def _platform(*args, **kwargs) -> str:
    return "Windows-10-10.0.0-Test"


def _win32_ver() -> tuple[str, str, str, str]:
    return ("10", "10.0.0", "", "")


def _uname():
    return platform.uname_result(
        system="Windows",
        node=os.environ.get("COMPUTERNAME", "localhost"),
        release="10",
        version="10.0.0",
        machine=_machine(),
    )


platform.machine = _machine
platform.processor = _processor
platform.platform = _platform
platform.win32_ver = _win32_ver
platform.uname = _uname
