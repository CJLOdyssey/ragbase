"""可观测性事件、trace、错误和健康检查的调试 API 路由器。

仅限管理员：记录的 payload 包含请求体（密钥/认证路径除外）和
完整堆栈跟踪 —— 普通成员绝不可读取。
"""

from typing import Any

from auth.auth_rbac import require_role
from core.infra.circuit_breaker import llm_circuit
from core.infra.logging_config import get_logger
from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse

from observability.analyzer import analyze_trace, recent_errors_report
from observability.startup_guard import health as guard_health
from observability.store import get_store

logger = get_logger(__name__)

router = APIRouter(
    prefix="/api/debug",
    tags=["debug"],
    dependencies=[Depends(require_role("admin"))],
)


@router.get("/events")
def list_events(
    trace_id: str | None = Query(None),
    q: str | None = Query(None),
    errors: bool = Query(False),
    slow: float | None = Query(None),
    seconds: int = Query(300),
    limit: int = Query(50),
) -> Any:
    """列出可观测性事件，支持可选过滤条件。"""
    store = get_store()
    if trace_id:
        data = store.by_trace(trace_id, limit)
    elif q:
        data = store.search(q, limit)
    elif errors:
        data = store.recent_errors(seconds, limit)
    elif slow is not None:
        data = store.slow_events(slow, seconds, limit)
    else:
        data = store.recent(seconds, limit)
    return {"events": data, "total": len(data)}


@router.get("/trace/{trace_id}")
def trace_detail(trace_id: str) -> Any:
    """按 ID 分析单条 trace。"""
    return analyze_trace(trace_id)


@router.get("/errors")
def errors(seconds: int = Query(300)) -> Any:
    """列出近期的错误报告。"""
    return {"reports": recent_errors_report(seconds)}


@router.get("/stats")
def stats(seconds: int = Query(300)) -> Any:
    """返回按级别分组的事件计数。"""
    return get_store().stats(seconds)


@router.get("/health")
def observability_health() -> Any:
    """健康检查，包含自检和启动守卫状态。"""
    store = get_store()
    try:
        count = store.count()
        self_check = store.self_check()
        guard = guard_health()
        degraded = (
            self_check["write_errors"] > 0
            or self_check["disk_errors"] > 0
            or self_check["queue_size"] > 100
            or guard.get("crashed")
        )
        status = "degraded" if degraded else "ok"
        return {
            "status": status,
            "events_stored": count,
            "startup": guard,
            **self_check,
        }
    except Exception:
        logger.exception("Observability self-health query failed")
        return JSONResponse(
            status_code=500,
            content={"status": "error", "detail": "observability store unavailable", "write_errors": -1},
        )


@router.get("/circuit-breakers")
def circuit_breakers() -> Any:
    """返回所有断路器的当前状态。"""
    return {"circuit_breakers": [llm_circuit.status()]}
