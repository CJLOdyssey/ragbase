"""Celery 任务注册表。"""

import os
import time
from collections.abc import Callable
from typing import Any, cast

from broker import celery_app
from core.infra.logging_config import get_logger
from core.mock_fallback import ENABLE as ENABLE_MOCK_FALLBACK
from kb_package.exporter import run_export_job
from kb_package.importer import run_import_job
from kb_package.paths import run_cleanup_transfer_jobs

from .agent_pipeline import _run_agent_pipeline
from .complete_pipeline import _complete_pipeline
from .health_snapshot import run_health_snapshot
from .index_knowledge_item import _index_knowledge_item
from .pipeline_utils import _report_run_error, _run_async, _try_mock_fallback
from .purge_orphan_vectors import run_purge_orphan_vectors
from .reindex_sweep import run_reindex_sweep

logger = get_logger(__name__)


def _task(*args: Any, **kwargs: Any) -> Callable[..., Any]:
    return cast(Callable[..., Any], celery_app.task(*args, **kwargs))


@_task(bind=True, max_retries=2, default_retry_delay=5)
def run_agent(
    self: Any,
    requirement: str,
    run_id: str | None = None,
    session_id: str | None = None,
    api_key: str | None = None,
    api_base: str | None = None,
    model: str | None = None,
    user_id: str = "system",
    prompt_id: str | None = None,
    model_settings: dict[str, Any] | None = None,
) -> Any:
    """在后台针对某个需求运行 agent 流水线。"""
    t0 = time.time()
    logger.info(
        "Celery task START | run=%s | session=%s | model=%s | retry=%d",
        run_id, session_id, model, self.request.retries,
    )
    assert run_id is not None, "run_id must be provided"

    try:
        result = _run_async(
            _run_agent_pipeline(
                requirement,
                run_id,
                session_id,
                api_key=api_key,
                api_base=api_base,
                model=model,
                user_id=user_id,
                prompt_id=prompt_id,
                model_settings=model_settings,
            )
        )
        elapsed = time.time() - t0
        logger.info(
            "Celery task SUCCESS | run=%s | elapsed=%.2fs | retry=%d",
            run_id, elapsed, self.request.retries,
        )
        return result
    except Exception as exc:
        elapsed = time.time() - t0
        logger.exception(
            "Celery task FAIL | run=%s | elapsed=%.2fs | retry=%d",
            run_id, elapsed, self.request.retries,
        )

        if ENABLE_MOCK_FALLBACK:
            result = _try_mock_fallback(requirement, run_id, session_id, exc)
            if result:
                logger.info(
                    "Celery task MOCK_FALLBACK | run=%s | elapsed=%.2fs",
                    run_id, time.time() - t0,
                )
                return result

        _report_run_error(run_id, exc)
        self.retry(exc=exc)


INDEX_TASK_MAX_RETRIES = max(0, int(os.environ.get("INDEX_TASK_MAX_RETRIES", "2")))
INDEX_TASK_RETRY_BASE_SECONDS = max(
    0.0, float(os.environ.get("INDEX_TASK_RETRY_BASE_SECONDS", "5"))
)
INDEX_TASK_SOFT_TIME_LIMIT = max(
    60, int(os.environ.get("INDEX_TASK_SOFT_TIME_LIMIT", "1500"))
)
INDEX_TASK_TIME_LIMIT = max(
    INDEX_TASK_SOFT_TIME_LIMIT + 60,
    int(os.environ.get("INDEX_TASK_TIME_LIMIT", "1800")),
)


@_task(
    bind=True,
    max_retries=INDEX_TASK_MAX_RETRIES,
    soft_time_limit=INDEX_TASK_SOFT_TIME_LIMIT,
    time_limit=INDEX_TASK_TIME_LIMIT,
)
def index_knowledge_item(
    self: Any,
    knowledge_item_id: str,
    user_id: str,
    parse_overrides: dict[str, Any] | None = None,
    reuse_chunks: bool = False,
) -> Any:
    """将资源的分块索引到 pgvector —— 异步、幂等。

    重试是安全的：流水线在写入前会清除旧分块，
    并在重新抛出异常前持久化失败的终态，
    因此第 N 次尝试绝不会遗留半索引的片段。
    """
    t0 = time.time()
    logger.info(
        "Celery index START | knowledge_item=%s | user=%s | retry=%d",
        knowledge_item_id, user_id, self.request.retries,
    )
    try:
        coro = (
            _index_knowledge_item(
                knowledge_item_id, user_id, parse_overrides, reuse_chunks
            )
            if reuse_chunks
            else _index_knowledge_item(knowledge_item_id, user_id, parse_overrides)
        )
        result = _run_async(coro)
        logger.info(
            "Celery index SUCCESS | knowledge_item=%s | elapsed=%.2fs | chunks=%s",
            knowledge_item_id, time.time() - t0, result.get("chunks"),
        )
        return result
    except Exception as exc:
        logger.exception(
            "Celery index FAIL | knowledge_item=%s | elapsed=%.2fs | retry=%d",
            knowledge_item_id, time.time() - t0, self.request.retries,
        )
        # 仅重试瞬时故障（网络/超时/429/5xx）；配置缺失、损坏文件、400 等
        # 永久错误立即失败，避免整条解析/OCR/LLM/嵌入链路无意义重跑。
        from core.infra.retry_policy import is_retryable_exception, retry_delay_seconds

        retries = int(getattr(self.request, "retries", 0) or 0)
        if retries >= INDEX_TASK_MAX_RETRIES or not is_retryable_exception(exc):
            raise
        countdown = retry_delay_seconds(
            exc, retries, base_seconds=INDEX_TASK_RETRY_BASE_SECONDS
        )
        raise self.retry(exc=exc, countdown=countdown) from exc


@_task()
def reindex_sweep() -> Any:
    """Celery beat 入口：为发生变化/未索引的资源排队重建索引。"""
    result = run_reindex_sweep()
    logger.info("Celery reindex sweep | queued=%s", result.get("queued"))
    return result


@_task()
def health_snapshot() -> Any:
    """Celery beat 入口：持久化每小时的综合健康分快照。

    不设置任务级重试：单用户故障在遍历内部被隔离
    （失败放行），而整个任务失败意味着基础设施不可用 ——
    beat 下一小时会再次触发。
    """
    result = run_health_snapshot()
    logger.info(
        "Celery health snapshot | users=%s | failed=%s | pruned=%s",
        result.get("users"), result.get("failed"), result.get("pruned"),
    )
    return result


@_task()
def purge_orphan_vectors() -> Any:
    """Celery beat 入口：清除未绑定知识库资源的向量分块。"""
    result = run_purge_orphan_vectors()
    logger.info("Celery purge orphans | purged=%s", result.get("purged"))
    return result


@_task()
def complete_agent(
    content: str,
    run_id: str,
    api_key: str,
    api_base: str | None = None,
    model: str | None = None,
    thinking: str | None = None,
    question: str | None = None,
) -> Any:
    """在后台持久化已完成 run 的最终答案。

    有意不设置重试：流式事件已经发布到客户端通道，重放任务会导致
    重复推送；失败会在 _complete_pipeline 内部被终结化处理
    （更新 run 状态 + 错误事件）。
    """
    t0 = time.time()
    logger.info(
        "Celery complete START | run=%s | model=%s | thinking=%s",
        run_id, model, bool(thinking),
    )
    try:
        result = _run_async(
            _complete_pipeline(content, run_id, api_key, api_base, model, thinking, question)
        )
        elapsed = time.time() - t0
        logger.info(
            "Celery complete SUCCESS | run=%s | elapsed=%.2fs",
            run_id, elapsed,
        )
        return result
    except Exception:
        elapsed = time.time() - t0
        logger.exception(
            "Celery complete FAIL | run=%s | elapsed=%.2fs",
            run_id, elapsed,
        )
        raise


# ---- 知识库归档导出/导入与清理 -------------------------------------------

KB_TRANSFER_SOFT_TIME_LIMIT = max(
    300, int(os.environ.get("KB_TRANSFER_SOFT_TIME_LIMIT", "3000"))
)
KB_TRANSFER_TIME_LIMIT = max(
    KB_TRANSFER_SOFT_TIME_LIMIT + 60,
    int(os.environ.get("KB_TRANSFER_TIME_LIMIT", "3300")),
)


@_task(
    bind=True,
    max_retries=0,
    soft_time_limit=KB_TRANSFER_SOFT_TIME_LIMIT,
    time_limit=KB_TRANSFER_TIME_LIMIT,
)
def export_knowledge_base(self: Any, job_id: str) -> Any:
    """异步打包知识库归档；状态、进度、失败原因全部落库。"""
    return _run_async(run_export_job(job_id))


@_task(
    bind=True,
    max_retries=0,
    soft_time_limit=KB_TRANSFER_SOFT_TIME_LIMIT,
    time_limit=KB_TRANSFER_TIME_LIMIT,
)
def import_knowledge_base(self: Any, job_id: str, retry_failed: bool = False) -> Any:
    """异步执行归档导入与向量嵌入；单条失败写入错误报告并继续其他条目。"""
    return _run_async(run_import_job(job_id, retry_failed=retry_failed))


@_task()
def cleanup_knowledge_transfer() -> Any:
    """Celery beat 入口：清理过期的导出包、上传归档与错误报告。"""
    return run_cleanup_transfer_jobs()
