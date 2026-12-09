"""任务辅助工具函数。"""
import asyncio
import contextlib
import json
import os
import time
import tracemalloc
from typing import Any

from broker import publish_run_message
from core.infra.logging_config import get_logger
from core.llm_balance import is_balance_error
from core.mock_fallback import run_mock
from repository import (
    create_memory_entry,
    update_run_result,
    update_run_status,
)

logger = get_logger(__name__)

# ── 共享内存诊断 ─────────────────────────────────────────────
_baseline_snapshot: tracemalloc.Snapshot | None = None


def _read_rss_kb() -> int | None:
    """当前进程的 RSS（KB，来自 Linux /proc），不可用时返回 None。"""
    try:
        pid = os.getpid()
        with open(f"/proc/{pid}/status") as f:
            return int(f.read().split("VmRSS:")[1].split()[0])
    except Exception:
        return None


def log_memory_diff() -> None:
    """记录当前 RSS 以及可选的 tracemalloc 差值，用于内存泄漏检测。"""
    global _baseline_snapshot
    rss_kb = _read_rss_kb()
    if rss_kb is not None:
        logger.info("[MEM] pid=%s rss=%dKB", os.getpid(), rss_kb)
    if not tracemalloc.is_tracing():
        return
    current = tracemalloc.take_snapshot()
    if _baseline_snapshot is None:
        _baseline_snapshot = current
        return
    diff = current.compare_to(_baseline_snapshot, "lineno")
    top = [str(d) for d in diff[:10] if d.size_diff > 0]
    if top:
        logger.info("[MEM] top growth:\n%s", "\n".join(top))
    _baseline_snapshot = current


# 每个流水线入口都用全新的 asyncio.run() 事件循环驱动协程。
# 这样做是安全的，因为异步资源以事件循环为键存放于循环级作用域，
# 而非线程级：broker.get_redis() 为每个事件循环各保留一个 Redis
# 连接池（以循环对象为键，过期的池会被淘汰），因此每次调用新建的
# 循环绝不会复用绑定在已关闭循环上的连接。
def _run_async(coro: Any) -> Any:
    return asyncio.run(coro)


def _is_balance_error(exc: Exception) -> bool:
    """检查异常是否由模型余额/配额不足引起。"""
    return is_balance_error(str(exc))


def _report_run_error(run_id: str, exc: Exception) -> None:
    try:
        logger.error("Run %s failed: %s", run_id, exc, exc_info=True)
        if _is_balance_error(exc):
            _run_async(
                publish_run_message(
                    run_id,
                    {
                        "type": "balance_warning",
                        "content": "模型余额不足，请检查 API Key 配置并确保账户有足够额度",
                    },
                )
            )
        _run_async(update_run_status(run_id, "error"))
        _run_async(
            publish_run_message(
                run_id,
                {
                    "type": "status",
                    "status": "error",
                    # 原始异常文本可能来自第三方库（多为英文），只写日志、
                    # 不透传给客户端；客户端拿到的是稳定的中文文案。
                    "error": "任务执行失败，请查看日志了解详情",
                },
            )
        )
    except Exception:
        logger.exception("Failed to update error status for run %s", run_id)


def _try_mock_fallback(
    requirement: str, run_id: str, session_id: str | None, original_exc: Exception,
) -> dict[str, Any] | None:
    try:
        output = _run_async(run_mock(requirement, run_id, session_id))
        _run_async(
            update_run_result(
                run_id=run_id, pm_document="", code=output.response,
                review="LangGraph fallback", approved=True, status="converged",
            )
        )
        _run_async(
            publish_run_message(
                run_id,
                {"type": "result", "status": "completed", "approved": True,
                 "pm_document": "", "code": output.response, "review": "LangGraph fallback"},
            )
        )
        if session_id:
            with contextlib.suppress(Exception):
                _run_async(_save_output_memories(session_id, run_id, output.response, {}))
        return {"run_id": run_id, "status": "completed", "fallback": True}
    except Exception as mock_exc:
        logger.exception("Mock fallback also failed for run=%s", run_id)
        _report_run_error(run_id, original_exc)
        raise mock_exc


def _parse_json_field(field: Any) -> list[Any]:
    if isinstance(field, str):
        try:
            return json.loads(field) if field else []
        except (json.JSONDecodeError, TypeError):
            return []
    return field or []


def _build_session_context(memories: list[Any]) -> str:
    """把记忆摘要拼成历史上下文，超出 MEMORY_TOTAL_CHARS 时从最旧的丢弃。"""
    if not memories:
        return ""

    from core.context_budget import MEMORY_TOTAL_CHARS, join_within_budget

    lines = [f"- [{m.content_type}] {m.agent_role}: {m.summary}" for m in memories]
    body, dropped = join_within_budget(
        lines, total_limit=MEMORY_TOTAL_CHARS, separator="\n"
    )
    if dropped:
        from core.infra.logging_config import get_logger

        get_logger(__name__).info("memory budget: dropped %d of %d entries", dropped, len(lines))
    return f"\n\n【历史上下文】\n{body}"


async def _get_rag_context(
    query: str,
    session_id: str,
    user_id: str = "anonymous",
    run_id: str | None = None,
) -> tuple[str, list[dict[str, Any]]]:
    """检索用于引用的 RAG 上下文 + 结构化来源。

    双路径检索：同时搜索 session 绑定的知识库（资源向量），
    以及 session 自身的消息记忆（对话向量）。
    结果按文本内容合并去重。

    返回（供 LLM 使用的纯文本上下文，
    供消息前端使用的分块级来源列表）。任何失败时：
    返回空上下文、无来源 —— 检索绝不能中断聊天。
    """
    try:
        from rag.rag_pipeline import (
            resolve_embedding_provider,
            retrieve_results_and_context,
        )
        from repository.session_repo import get_session

        # 每请求解析一次，两次检索共用同一个实例；配置不落模块变量。
        provider = await resolve_embedding_provider(user_id)
        if provider is None:
            return "", []
        started = time.perf_counter()

        # 解析会话绑定的知识库知识条目 ID，用于知识库范围检索。
        kb_knowledge_item_ids: list[str] | None = None
        sess = await get_session(session_id)
        kb_ids = getattr(sess, "knowledge_base_ids", None) if sess else None
        if isinstance(kb_ids, str):
            import json as _json
            kb_ids = _json.loads(kb_ids)
        if kb_ids:
            from repository.knowledge_items import list_knowledge_item_ids_by_kb

            all_knowledge_item_ids: list[str] = []
            for kb_id in kb_ids:
                aids = await list_knowledge_item_ids_by_kb(kb_id, user_id)
                all_knowledge_item_ids.extend(aids)
            if all_knowledge_item_ids:
                kb_knowledge_item_ids = all_knowledge_item_ids

        # 每个范围检索一次；每次同时产出上下文与引用。
        kb_context: str = ""
        kb_sources: list[dict[str, Any]] = []
        if kb_knowledge_item_ids:
            kb_context, kb_sources = await retrieve_results_and_context(
                query=query,
                user_id=user_id,
                knowledge_item_ids=kb_knowledge_item_ids,
                top_k=5,
                rerank=True,
                provider=provider,
            )

        mem_context, mem_sources = await retrieve_results_and_context(
            query=query,
            user_id=user_id,
            session_id=session_id,
            top_k=5,
            rerank=True,
            provider=provider,
        )

        # 合并：知识库引用优先，其次记忆，按文本去重。
        seen_texts: set[str] = set()
        sources: list[dict[str, Any]] = []
        for src in kb_sources + mem_sources:
            text_key = src.get("text", "")
            if text_key not in seen_texts:
                seen_texts.add(text_key)
                sources.append(src)
        sources = sources[:5]
        context = (kb_context + "\n\n" + mem_context).strip()
        latency_ms = int((time.perf_counter() - started) * 1000)
        # OWASP LLM08：追加式检索活动日志（query/sources/
        # latency/user）——尽力而为，绝不能中断会话。
        with contextlib.suppress(Exception):
            from repository.retrieval_logs import create_retrieval_log

            await create_retrieval_log(
                user_id=user_id,
                session_id=session_id,
                run_id=run_id,
                query=query,
                latency_ms=latency_ms,
                hit_count=len(sources),
                sources=sources,
                top_k=5,
                rerank=True,
            )
        # 影子检索：环境变量控制，尽力而为，写入独立表。
        with contextlib.suppress(Exception):
            await _run_shadow_retrieval(query, session_id, user_id, provider)
        return context, sources
    except Exception:
        logger.warning("RAG context retrieval failed for session %s", session_id, exc_info=True)
        return "", []


async def _run_shadow_retrieval(
    query: str, session_id: str | None, user_id: str, provider: Any = None
) -> None:
    """O4：影子检索 —— 在变体配置下重放查询。

    由环境变量 RAG_SHADOW_VARIANTS 启用，例如
    "rerank:false,min_score:0.55"（覆盖主配置的 key:value 对）。
    结果写入仅追加的 shadow_retrieval_logs 表 —— 绝不写入
    retrieval_logs，以免污染在线监控指标。尽力而为。
    """
    variants_raw = os.environ.get("RAG_SHADOW_VARIANTS")
    if not variants_raw:
        return
    kwargs: dict[str, Any] = {}
    for pair in variants_raw.split(","):
        key, _, value = pair.strip().partition(":")
        if not key or not value:
            continue
        if key == "rerank":
            kwargs["rerank"] = value.lower() == "true"
        elif key == "top_k":
            kwargs["top_k"] = int(value)
        elif key == "min_score":
            kwargs["min_score"] = float(value)
    if not kwargs:
        return

    from rag.rag_pipeline import retrieve_sources
    from repository.shadow_retrieval import create_shadow_log

    started = time.perf_counter()
    sources = await retrieve_sources(
        query=query,
        user_id=user_id,
        session_id=session_id,
        top_k=kwargs.get("top_k", 3),
        rerank=kwargs.get("rerank", True),
        min_score=kwargs.get("min_score"),
        provider=provider,
    )
    shadow_ms = int((time.perf_counter() - started) * 1000)
    await create_shadow_log(
        user_id=user_id,
        session_id=session_id,
        query=query,
        variant=variants_raw,
        latency_ms=shadow_ms,
        hit_count=len(sources),
        sources=sources,
        top_k=kwargs.get("top_k", 3),
        rerank=kwargs.get("rerank", True),
        min_score=kwargs.get("min_score"),
    )


async def _save_output_memories(session_id: str, run_id: str, response: str, metadata: dict[str, Any]) -> None:
    """为 run 的输出保存一条摘要 memory 条目。"""
    summary = response[:200].replace("\n", " ")
    try:
        await create_memory_entry(
            session_id=session_id,
            run_id=run_id,
            agent_role="assistant",
            content_type="content",
            summary=summary,
            details=response[:2000],
        )
    except Exception:
        logger.exception("Failed to save memory for run %s", run_id)
