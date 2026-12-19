"""FastAPI 应用入口 —— app 工厂、中间件、路由器、错误处理。"""

import importlib
import os
import secrets
import sys
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.responses import Response

# 以 `python backend/src/core/app.py` 方式运行时，使 `backend` 可导入。
sys.path.insert(0, str(Path(__file__).parent.parent))

# ── 启动守卫（必须最先执行——捕获初始化前的崩溃）──────────────
from observability.startup_guard import mark_starting

mark_starting()

from routers import (
    admin_users,
    attachments,
    audio,
    auth,
    events,
    feedback,
    feedback_review,
    keys,
    knowledge_bases,
    knowledge_items,
    knowledge_transfer,
    models,
    monitoring,
    prompts,
    providers,
    query,
    rag_test,
    retrieval_logs,
    run_continue,
    runs,
    sessions,
    versions,
)

from core.app_lifespan import shutdown, startup
from core.env import env_float
from core.error_codes import ErrorCode
from core.infra.logging_config import get_logger

logger = get_logger(__name__)

APP_VERSION = "0.1.0"


# Sentry APM——必须在 FastAPI 应用构建前初始化。
_sentry_dsn = os.environ.get("SENTRY_DSN", "")
if _sentry_dsn:
    sentry_sdk: Any = importlib.import_module("sentry_sdk")
    FastApiIntegration: Any = importlib.import_module("sentry_sdk.integrations.fastapi").FastApiIntegration
    StarletteIntegration: Any = importlib.import_module("sentry_sdk.integrations.starlette").StarletteIntegration

    sentry_sdk.init(
        dsn=_sentry_dsn,
        environment=os.environ.get("SENTRY_ENVIRONMENT", "development"),
        integrations=[
            StarletteIntegration(),
            FastApiIntegration(),
        ],
        traces_sample_rate=env_float("SENTRY_TRACES_SAMPLE_RATE", 0.1),
        profiles_sample_rate=env_float("SENTRY_PROFILES_SAMPLE_RATE", 0.1),
        send_default_pii=False,
    )
    logger.info("Sentry initialized (environment=%s)", os.environ.get("SENTRY_ENVIRONMENT", "development"))
else:
    logger.info("Sentry DSN not configured — error tracking disabled")


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """应用生命周期管理器 —— 运行启动和关闭钩子。"""
    await startup(app)
    yield
    await shutdown(app)


_is_production = os.environ.get("RAGBASE_ENV", "development") == "production"

app = FastAPI(
    title="RagBase API",
    description="企业级 RAG 知识库问答平台 API — 文档上传、索引、检索、生成",
    version=APP_VERSION,
    # OWASP A02：生产环境关闭公开 API 文档（Schema 是攻击面地图）。
    docs_url=None if _is_production else "/docs",
    redoc_url=None if _is_production else "/redoc",
    openapi_url=None if _is_production else "/openapi.json",
    lifespan=lifespan,
)


# ── OpenAPI 安全声明 ───────────────────────────────────────────────────────
# RagBase 使用全局 AuthMiddleware（Starlette），而非逐个路由写
# FastAPI Depends。真实鉴权由该中间件完成；custom_openapi() 的作用是让
# 生成的 OpenAPI 规范声明 Bearer 方案，使 Swagger UI 显示「Authorize」
# 按钮，客户端生成器也会带上 JWT 认证头。
def custom_openapi() -> dict[str, Any]:
    """构建带安全声明的 OpenAPI schema。

    由 FastAPI 在首次请求 /openapi.json 时惰性调用。结果缓存
    在 ``app.openapi_schema`` 上，后续调用为 O(1)。
    """
    if app.openapi_schema:
        return app.openapi_schema

    from fastapi.openapi.utils import get_openapi

    openapi_schema = get_openapi(
        title=app.title,
        description=app.description,
        version=app.version,
        routes=app.routes,
    )

    # 声明 Bearer JWT 方案（与 auth.py 的 JWT 逻辑一致）。
    openapi_schema.setdefault("components", {}).setdefault(
        "securitySchemes", {}
    )["Bearer"] = {
        "type": "http",
        "scheme": "bearer",
        "bearerFormat": "JWT",
        "description": "使用 /api/auth/login 获取的 JWT token",
    }

    # 全局应用 Bearer——所有路由默认需要认证。
    # 公开路由可用 `security: []` 单独覆盖。
    openapi_schema["security"] = [{"Bearer": []}]

    app.openapi_schema = openapi_schema
    return app.openapi_schema


app.openapi = custom_openapi  # type: ignore[method-assign]  # 覆盖 FastAPI 的钩子


from observability import router as debug_router

app.include_router(debug_router)


# 中间件——Starlette 按添加顺序反向包裹，因此最后一次 add_middleware
# 调用的是最外层中间件。执行顺序（请求进入）：
# 请求体大小 → 安全响应头 → CSP → CORS → 请求日志 → 限流 → 认证。
# 限流必须排在认证之前，否则未认证洪水会先消耗数据库连接池。
from auth import AuthMiddleware

app.add_middleware(AuthMiddleware)

from core.infra.rate_limit import RateLimitMiddleware

app.add_middleware(
    RateLimitMiddleware,
    rate=int(os.environ.get("RATE_LIMIT", "60")),
    window_seconds=int(os.environ.get("RATE_LIMIT_WINDOW", "60")),
)

from core.infra.request_logger import RequestLogMiddleware

app.add_middleware(RequestLogMiddleware)

_cors_origins_raw = os.environ.get("CORS_ORIGINS", "")
if _cors_origins_raw:
    _cors_origins = [o.strip() for o in _cors_origins_raw.split(",") if o.strip()]
elif _is_production:
    # OWASP A02：生产环境必须显式配置允许来源——不允许静默回退到开发默认值。
    _prod_origin = os.environ.get("CORS_ORIGIN")
    if not _prod_origin:
        raise RuntimeError(
            "RAGBASE_ENV=production requires CORS_ORIGINS (comma-separated) "
            "or CORS_ORIGIN to be set — refusing to start with permissive "
            "development defaults (OWASP A02)."
        )
    _cors_origins = [_prod_origin]
else:
    # 仅在未显式设置 CORS_ORIGINS 时使用开发默认值。
    _cors_origins = [
        "http://localhost:5173",
        "http://localhost:5174",
        "http://localhost:5175",
        "http://localhost:8080",
        "http://localhost:8081",
        "http://localhost:8082",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:5174",
        "http://127.0.0.1:5175",
        "http://127.0.0.1:8080",
        "http://127.0.0.1:8081",
        "http://127.0.0.1:8082",
    ]
    _prod_origin = os.environ.get("CORS_ORIGIN")
    if _prod_origin:
        _cors_origins.append(_prod_origin)
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "X-Requested-With", "Accept"],
)

from core.infra.csp_middleware import CSPMiddleware

app.add_middleware(CSPMiddleware)

from core.infra.security_headers_middleware import SecurityHeadersMiddleware

app.add_middleware(SecurityHeadersMiddleware)

from core.infra.request_size_middleware import RequestSizeLimitMiddleware

app.add_middleware(RequestSizeLimitMiddleware)


# ── 路由注册 ────────────────────────────────────────────────────────────────
routers = [auth, events, runs, run_continue, sessions, attachments, audio, models, keys,
           prompts, providers, versions, knowledge_items, feedback, monitoring, feedback_review,
           query, retrieval_logs,
           admin_users, knowledge_bases, knowledge_transfer, rag_test]
for r in routers:
    app.include_router(r.router)


# ── 异常处理 ────────────────────────────────────────────────────────────────
_HTTP_ERROR_CODES = {
    400: ErrorCode.INVALID_REQUEST,
    401: ErrorCode.AUTH_UNAUTHORIZED,
    403: ErrorCode.AUTH_INSUFFICIENT_ROLE,
    404: ErrorCode.NOT_FOUND,
    409: ErrorCode.INVALID_REQUEST,
    413: ErrorCode.INVALID_REQUEST,
    429: ErrorCode.RATE_LIMITED,
}


def _localize_detail(detail: object, status_code: int) -> str:
    """把框架抛出的英文默认文案归一化为中文，避免第三方文本泄漏到响应。

    只转换纯 ASCII 的英文 detail；结构化错误（dict）与业务方已写的中文
    文案都不动。状态码到中文的映射复用错误码表，缺失时给通用兜底。
    """
    if not isinstance(detail, str) or not detail:
        return "请求失败"
    if not detail.isascii():
        return detail
    code = _HTTP_ERROR_CODES.get(status_code)
    if code is not None:
        from core.error_codes import _DEFAULT_MESSAGES, _FALLBACK_MESSAGE

        return _DEFAULT_MESSAGES.get(code, _FALLBACK_MESSAGE)
    if status_code < 500:
        return "请求参数或状态不合法"
    return "服务器内部错误"


@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException) -> JSONResponse:
    if isinstance(exc.detail, dict) and isinstance(exc.detail.get("error"), dict):
        content = {"detail": exc.detail}
    else:
        code = _HTTP_ERROR_CODES.get(exc.status_code, ErrorCode.INVALID_REQUEST)
        message = _localize_detail(exc.detail, exc.status_code)
        content = {"detail": {"error": {"code": code.value, "message": message}}}
    return JSONResponse(status_code=exc.status_code, content=content, headers=exc.headers)


@app.exception_handler(RequestValidationError)
async def request_validation_exception_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    logger.warning("Request validation failed | path=%s", request.url.path)
    return JSONResponse(
        status_code=422,
        content={
            "detail": {
                "error": {"code": ErrorCode.VALIDATION_ERROR.value, "message": "请求参数校验失败"},
            },
        },
    )


@app.exception_handler(Exception)
def global_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    """处理未捕获异常 —— 记录日志并返回 500 JSON 响应。"""
    logger.error(
        "Unhandled exception on %s %s: %s", request.method, request.url.path, exc, exc_info=True
    )
    return JSONResponse(
        status_code=500,
        content={
            "detail": {
                "error": {"code": ErrorCode.INTERNAL_ERROR.value, "message": "服务器内部错误，请查看日志了解详情"},
            },
        },
    )


# ── 健康检查 / 指标 / 版本 ──────────────────────────────────────────────────


def _get_process_cpu_seconds() -> float | None:
    """返回本进程消耗的总 CPU 秒数（来自 /proc/pid/stat）。

    Linux 以时钟滴答为单位给出 utime+stime（字段 13-14）和
    cutime+cstime（字段 15-16），其中 CLK_TCK 几乎总是 100。
    """
    try:
        with open(f"/proc/{os.getpid()}/stat") as f:
            parts = f.read().split()
        total_ticks = int(parts[13]) + int(parts[14]) + int(parts[15]) + int(parts[16])
        return round(total_ticks / 100, 1)  # Linux 上 CLK_TCK=100
    except Exception:
        return None


@app.get("/api/metrics")
async def metrics(request: Request) -> Response:
    """Prometheus 指标端点；生产环境必须配置 METRICS_TOKEN。"""
    metrics_token = os.environ.get("METRICS_TOKEN", "")
    is_production = os.environ.get("RAGBASE_ENV", "development") == "production"
    if is_production and not metrics_token:
        return Response(status_code=404)
    if metrics_token:
        auth_header = request.headers.get("Authorization", "")
        expected = f"Bearer {metrics_token}"
        if not secrets.compare_digest(auth_header, expected):
            return JSONResponse(
                status_code=401,
                content={"detail": {"error": {"code": ErrorCode.AUTH_UNAUTHORIZED.value, "message": "未授权"}}},
            )
    from core.infra.metrics import metrics_endpoint
    return metrics_endpoint()


@app.get("/api/health")
async def health() -> JSONResponse:
    """深度健康检查 —— 校验 DB、Redis 和自身 CPU 健康状态。"""
    from repository.health import check_database, check_redis

    db_status = await check_database()
    redis_status = await check_redis()
    cpu_seconds = _get_process_cpu_seconds()

    checks: dict[str, str] = {"database": db_status, "redis": redis_status}
    if cpu_seconds is not None:
        checks["cpu_seconds"] = str(cpu_seconds)

    healthy = db_status == "ok" and redis_status == "ok"
    status_code = 200 if healthy else 503
    return JSONResponse(
        content={"status": "healthy" if healthy else "degraded", "checks": checks},
        status_code=status_code,
    )


@app.get("/api/version")
def version() -> dict[str, str]:
    """应用版本端点。"""
    return {"version": APP_VERSION}


if __name__ == "__main__":
    import uvicorn
    port = int(os.environ.get("PORT", "8080"))
    logger.info("Starting uvicorn on 0.0.0.0:%d", port)
    uvicorn.run("backend.core.app:app", host="0.0.0.0", port=port, reload=True)
