"""测试共享的进程级全局单例的快照/恢复生命周期。

``core.infra.database`` 保存进程级单例（engine、session
factory 等），``core.app_lifespan`` 暴露 ``init_db``。多个测试
包会重绑定这些全局变量；每次重绑定都必须配对一次恢复，否则
状态会泄漏到同一 xdist worker 上无关的测试（症状只在特定文件
顺序下出现 —— 典型的隔离性 flaky bug）。

本模块是该生命周期的唯一所有者（SINGLE OWNER）：

- conftest 通过 :func:`patch_test_globals` 临时重绑定全局变量；
- 根 conftest 安装 autouse 守卫，在每次测试前捕获状态、测试后
  恢复，捕获任何未受管理的修改。

未知属性名会立即抛出 ``KeyError``，因此拼写错误绝不会
静默创建一个新的模块属性。
"""

from __future__ import annotations

import contextlib
from collections.abc import Iterator, Mapping
from dataclasses import dataclass, field
from typing import Any

import core.app_lifespan as _lifespan_mod
import core.infra.database as _db_mod

#: Every ``core.infra.database`` global a test may legitimately rebind.
_DB_ATTRS: tuple[str, ...] = (
    "_async_engine",
    "_engine_loop",
    "_async_session_factory",
    "_factory_loop",
    "DATABASE_URL",
    "_LOOP_BOUND_DRIVER",
)

#: Every ``core.app_lifespan`` global a test may legitimately rebind.
_LIFESPAN_ATTRS: tuple[str, ...] = ("init_db",)


@dataclass(frozen=True)
class GlobalStateSnapshot:
    """在某一时刻捕获的所有被跟踪全局变量的值。"""

    db_attrs: dict[str, Any] = field(default_factory=dict)
    lifespan_attrs: dict[str, Any] = field(default_factory=dict)


def capture_global_state() -> GlobalStateSnapshot:
    """将所有被跟踪的全局变量读入一个不可变快照。"""
    return GlobalStateSnapshot(
        db_attrs={name: getattr(_db_mod, name) for name in _DB_ATTRS},
        lifespan_attrs={name: getattr(_lifespan_mod, name) for name in _LIFESPAN_ATTRS},
    )


def restore_global_state(snapshot: GlobalStateSnapshot) -> None:
    """写回快照，撤销快照生成后发生的所有修改。"""
    for name, value in snapshot.db_attrs.items():
        setattr(_db_mod, name, value)
    for name, value in snapshot.lifespan_attrs.items():
        setattr(_lifespan_mod, name, value)


@contextlib.contextmanager
def patch_test_globals(
    *,
    db: Mapping[str, Any] | None = None,
    lifespan: Mapping[str, Any] | None = None,
) -> Iterator[None]:
    """临时重绑定被跟踪的全局变量；退出时始终恢复。

    Usage::

        with patch_test_globals(db={"_async_session_factory": factory}):
            ...

    即使代码块抛出异常也会恢复先前状态，因此覆盖性测试
    绝不会污染同一 worker 上的后续测试。
    """
    unknown = set(db or {}) - set(_DB_ATTRS)
    unknown |= set(lifespan or {}) - set(_LIFESPAN_ATTRS)
    if unknown:
        msg = f"untracked global(s) {sorted(unknown)}; known: {_DB_ATTRS + _LIFESPAN_ATTRS}"
        raise KeyError(msg)

    snapshot = capture_global_state()
    for name, value in (db or {}).items():
        setattr(_db_mod, name, value)
    for name, value in (lifespan or {}).items():
        setattr(_lifespan_mod, name, value)
    try:
        yield
    finally:
        restore_global_state(snapshot)
