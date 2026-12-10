"""单智能体流水线 —— 工具发现、RAG 上下文和图执行。"""

# ruff: noqa: E402 — imports after tracemalloc setup are intentional
import asyncio
import contextlib
import gc
import os
import subprocess
import time
import tracemalloc
from collections import Counter
from typing import Any

from broker import publish_run_message, publish_user_event
from checkpoint import close_checkpointer, create_checkpointer_async
from core.config import load_config
from core.infra.logging_config import get_logger
from graph.errors import EmptyCompletionError
from graph.graph import SingleAgentGraph
from langchain_core.messages import AIMessage, BaseMessage, HumanMessage
from repository import (
    get_messages,
    get_run_ancestors,
    get_session_memories,
    get_session_messages,
    list_attachments_by_run,
    update_message_content,
    update_run_result,
    update_run_status,
)
from repository.keys import log_key_usage
from streaming.emitter import StreamEmitter

from .pipeline_utils import (
    _build_session_context,
    _get_rag_context,
    _save_output_memories,
    log_memory_diff,
)

logger = get_logger(__name__)

_run_counter = 0
_AGENT_TIMEOUT = int(os.environ.get("AGENT_TIMEOUT", "600"))  # 默认 10 分钟


def _context_char_budget(raw: Any) -> int | None:
    """把 ``128K`` / ``1M`` 上下文标签换算成字符预算（约 4 字符/token）。"""
    text = str(raw or "").strip().upper()
    if not text:
        return None
    multiplier = 1
    if text.endswith("K"):
        multiplier, text = 1024, text[:-1]
    elif text.endswith("M"):
        multiplier, text = 1024 * 1024, text[:-1]
    try:
        tokens = int(float(text) * multiplier)
    except ValueError:
        return None
    return tokens * 4


async def _notify_session_changed(user_id: str, session_id: str | None) -> None:
    """向其他客户端广播 session 更新（跨客户端同步）。失败时放行。"""
    if not session_id or not user_id:
        return
    try:
        await publish_user_event(
            user_id,
            {
                "type": "session.updated",
                "session_id": session_id,
                "ts": int(time.time()),
            },
        )
    except Exception:
        logger.debug("session sync notify failed for %s", session_id, exc_info=True)


def _guard_input(requirement: str) -> list[str]:
    """OWASP LLM01 输入过滤。

    用户消息中隐藏的控制字符/零宽字符绝不可能是合法的 ——
    直接拒绝。指令标记（可见文本）予以放行；
    调用方会将其记录为可疑内容。
    """
    from rag.rag_guard import scan_document

    reasons = scan_document(requirement)
    if any("zero-width/control" in r for r in reasons):
        raise ValueError("输入包含不可见控制字符，已拒绝")
    return reasons


def _flag_output(text: str) -> list[str]:
    """OWASP LLM01 输出过滤：标记带有注入标记的模型回答
    （仅记录日志 + 告警事件 —— 回答可能合法地引用了此类标记）。"""
    from rag.rag_guard import scan_document

    return scan_document(text)


async def _enforce_token_budget(user_id: str, run_id: str) -> bool:
    """OWASP LLM10 无限制资源消耗防护。

    每用户滚动 24 小时 token 预算（环境变量 USER_DAILY_TOKEN_BUDGET，
    0 表示禁用）。超出预算 → run 明确失败并向用户返回错误。
    """
    budget = int(os.environ.get("USER_DAILY_TOKEN_BUDGET", "0"))
    if budget <= 0 or user_id == "system":
        return True
    from datetime import UTC, datetime, timedelta

    from repository.keys_crud import sum_user_tokens_since

    used = await sum_user_tokens_since(
        user_id, datetime.now(UTC) - timedelta(days=1)
    )
    if used < budget:
        return True
    logger.warning(
        "[GUARD] user %s over 24h token budget %d (used %d)",
        user_id, budget, used,
    )
    with contextlib.suppress(Exception):
        await update_run_status(run_id, "error")
    with contextlib.suppress(Exception):
        await publish_run_message(
            run_id,
            {
                "type": "error",
                "message": f"近 24 小时 LLM 用量已达上限（{budget} tokens），请稍后或联系管理员",
            },
        )
    return False


def _kill_stuck_child_processes() -> None:
    """终止超时任务遗留的所有操作系统级子进程。

    ``asyncio.timeout`` 会取消协程，但**不会**杀死由库启动的
    操作系统子进程（例如 LangGraph 内部的 multiprocessing fork）。
    这些孤儿进程会无限期地持续消耗 CPU。
    """
    try:
        ppid = os.getpid()
        # argv 形式调用 ps，不经 shell 拼接（bandit B605）；ppid 为本进程 int，无注入面
        with subprocess.Popen(
            ["ps", "--ppid", str(ppid), "-o", "pid=", "--no-headers"],
            stdout=subprocess.PIPE,
            text=True,
        ) as pipe:
            children = pipe.stdout.read().strip().split() if pipe.stdout else []
        for pid_str in children:
            if not pid_str.strip():
                continue
            pid = int(pid_str)
            try:
                with open(f"/proc/{pid}/cmdline") as f:
                    cmd = f.read().replace("\0", " ")
                if "multiprocessing.spawn" in cmd:
                    logger.warning("[TASKS] Killing stuck child PID %d (cmd=%s…)", pid, cmd[:80])
                    os.kill(pid, 9)
            except (ProcessLookupError, FileNotFoundError, PermissionError):
                pass
    except Exception:
        logger.exception("[TASKS] Failed to clean up child processes")


async def _run_agent_pipeline(
    requirement: str,
    run_id: str,
    session_id: str | None,
    api_key: str | None = None,
    api_base: str | None = None,
    model: str | None = None,
    user_id: str = "system",
    prompt_id: str | None = None,
    model_settings: dict[str, Any] | None = None,
) -> dict[str, Any]:
    global _run_counter
    _run_counter += 1
    if os.environ.get("MEM_TRACE", "").lower() in ("1", "true", "yes") and not tracemalloc.is_tracing():
        tracemalloc.start(25)
        logger.info("[MEM] tracemalloc started")
    # tracemalloc 快照/对比是重量级同步 CPU 操作（500MB 堆、25
    # 层栈）——必须放到线程中，否则会阻塞 uvicorn 事件循环
    # 10 秒以上，导致前端 10 秒 axios 超时。
    await asyncio.to_thread(log_memory_diff)
    logger.info("=== ENTER _run_agent_pipeline run=#%s | run=%s ===", _run_counter, run_id)
    await update_run_status(run_id, "running")
    cfg = load_config()

    # OWASP LLM01 输入过滤：隐藏控制字符在任何 LLM/token 消耗前
    # 直接报错；可见的指令标记只记录日志。
    for reason in _guard_input(requirement):
        logger.warning("[GUARD] input flagged: %s", reason)

    # OWASP LLM10：按用户滚动 token 预算——每次 LLM 调用前检查。
    if not await _enforce_token_budget(user_id, run_id):
        return {"run_id": run_id, "status": "error"}

    effective_api_key = api_key
    effective_api_base = api_base
    effective_model = model or cfg.model

    # 用户选中的启用(active)提示词作为对话人设；草稿/不存在 → 空串不注入。
    system_prompt = ""
    if prompt_id:
        from graph.helpers import load_active_user_prompt

        system_prompt = await load_active_user_prompt(prompt_id)

    session_context = ""
    rag_sources: list[dict[str, Any]] = []
    if session_id:
        try:
            # 分支树：记忆按当前 run 的父链过滤（MemoryEntry.run_id），
            # 并行分支的记忆不注入新分支上下文（编辑 ≠ 续写）。
            chain_ids = {r.id for r in await get_run_ancestors(run_id)}
            memories = [
                m for m in await get_session_memories(session_id)
                if m.run_id in chain_ids
            ]
            if memories:
                session_context = _build_session_context(memories)
            rag_ctx, rag_sources = await _get_rag_context(
                requirement, session_id, user_id, run_id=run_id
            )
            if rag_ctx:
                session_context += "\n" + rag_ctx
        except Exception:
            logger.warning("Failed to load RAG context for session %s", session_id)

    # ── 附件上下文 ────────────────────────────────────────
    # 把当前 run 绑定附件的提取文本拼入 session_context，供模型读取。
    try:
        from core.context_budget import (
            ATTACHMENT_BLOCK_CHARS,
            ATTACHMENT_TOTAL_CHARS,
            join_within_budget,
        )

        atts = await list_attachments_by_run(run_id)
        blocks = [
            f"[附件: {a.filename}]\n{a.extracted_text}"
            for a in atts
            if a.extracted_text and a.extracted_text.strip()
        ]
        if blocks:
            # 附件走独立预算，避免长附件把知识库与记忆挤没
            attachment_ctx, dropped = join_within_budget(
                blocks,
                total_limit=ATTACHMENT_TOTAL_CHARS,
                block_limit=ATTACHMENT_BLOCK_CHARS,
            )
            if dropped:
                logger.info(
                    "attachment budget: dropped %d of %d attachments", dropped, len(blocks)
                )
            session_context = (
                session_context + "\n\n" + attachment_ctx
                if session_context
                else attachment_ctx
            )
    except Exception:
        logger.warning("Failed to load attachment context for run %s", run_id)

    # ── 短期记忆：父链轮次（分支感知）──
    chat_history: list[BaseMessage] = []
    if session_id:
        try:
            # 分支树：只回溯当前 run 的 parent 链（编辑分叉/续聊节点），
            # 不注入兄弟分支与选中节点之后的轮次。
            chain = await get_run_ancestors(run_id)
            for cr in chain[:-1]:  # 不含自身（自身 requirement 由 graph.run 追加）
                hist = await get_messages(cr.id)
                req = (cr.requirement or "").strip()
                # 去重：requirement 与 run 内首条 user 消息内容相同（常规轮次
                # 两者就是同一问题），只注入一次，省 token 不改变注入内容。
                first_user = next(
                    (m.content for m in hist if m.role == "user"), None
                )
                if req and req != (first_user or "").strip():
                    chat_history.append(HumanMessage(content=req))
                for m in hist:
                    if m.role == "user":
                        chat_history.append(HumanMessage(content=m.content))
                    elif m.role == "agent":
                        chat_history.append(AIMessage(content=m.content))
        except Exception:
            logger.warning("Failed to load branch history for run %s", run_id)

    try:
        checkpointer = await create_checkpointer_async()
        emitter = StreamEmitter(run_id, sources=rag_sources)
        # 上下文窗口：模型级 context.input 换算成字符预算（约 4 字符/token），
        # 超出部分截断，避免超出供应商上下文导致 400。
        context_input = (model_settings or {}).get("context", {}).get("input")
        max_chars = _context_char_budget(context_input)
        if max_chars and len(session_context) > max_chars:
            session_context = (
                session_context[:max_chars] + "\n[上下文已按模型窗口截断]"
            )
        graph = SingleAgentGraph(
            model=effective_model,
            api_key=effective_api_key or "",
            base_url=effective_api_base,
            checkpointer=checkpointer,
            model_settings=model_settings,
        )
        graph.set_stream_callback(emitter)
    except Exception as exc:
        # checkpointer / graph 构建失败同样不能让 run 卡在 running：
        # 此前该异常未被捕获（Task exception was never retrieved），run 会永久
        # 停在 running 且没有任何消息。这里统一标记 error 并发出错误事件。
        logger.error("[TASKS] Agent pipeline setup failed (run=%s): %s", run_id, exc)
        await publish_run_message(run_id, {"type": "error", "message": "执行失败，请查看服务日志"})
        await update_run_status(run_id, "error")
        await _notify_session_changed(user_id, session_id)
        return {"run_id": run_id, "status": "error"}

    try:
        async with asyncio.timeout(_AGENT_TIMEOUT):
            result = await graph.run(
                requirement=requirement,
                system_prompt=system_prompt,
                session_context=session_context,
                chat_history=chat_history,
                thread_id=run_id,
                run_id=run_id,
                no_rag_hits=not rag_sources,
            )
    except TimeoutError:
        logger.error("[TASKS] Agent pipeline timed out after %ds (run=%s)", _AGENT_TIMEOUT, run_id)
        await publish_run_message(run_id, {"type": "error", "message": "任务执行超时"})
        await update_run_status(run_id, "timeout")
        # 终止超时任务派生的所有操作系统子进程
        _kill_stuck_child_processes()
        await _notify_session_changed(user_id, session_id)
        return {"run_id": run_id, "status": "timeout"}
    except asyncio.CancelledError:
        # "停止生成"：task.cancel() 沿 await 链传播，上游 LLM 请求随之中断。
        logger.warning("[TASKS] Agent pipeline cancelled (run=%s)", run_id)
        # 半截内容也落库（只要有消息就入库）：取消时 emitter 中未 flush 的
        # 流式正文/思考保存为 chat_message，刷新后仍可见。
        with contextlib.suppress(Exception):
            await emitter.persist_partial()
        with contextlib.suppress(Exception):
            await update_run_status(run_id, "cancelled")
        await _notify_session_changed(user_id, session_id)
        with contextlib.suppress(Exception):
            await publish_run_message(run_id, {"type": "cancelled", "run_id": run_id})
        raise
    except EmptyCompletionError as exc:
        # 思考占满输出预算、且关闭思考重试后仍无正文：这是「模型没给出回答」，
        # 不能当成功。给出明确可操作的提示，而不是笼统的「执行失败」。
        logger.error(
            "[TASKS] Agent pipeline got empty answer (run=%s, finish=%s, thinking=%d chars)",
            run_id, exc.finish_reason, exc.thinking_chars,
        )
        await publish_run_message(
            run_id,
            {
                "type": "error",
                "code": "LLM_EMPTY_COMPLETION",
                "message": "模型本次没有生成回答（思考内容占满了输出上限）。请重试，或换用其他模型。",
            },
        )
        await update_run_status(run_id, "error")
        await _notify_session_changed(user_id, session_id)
        return {"run_id": run_id, "status": "error"}
    except Exception as exc:
        # LLM API 失败（HTTPStatusError 402/401/429 等）不得泄漏到
        # 任务外（“Task exception was never retrieved”），也不得让 run
        # 卡在 running。应发出错误事件并将 run 标记为失败。
        logger.error("[TASKS] Agent pipeline failed (run=%s): %s", run_id, exc)
        # 不向客户端透出原始异常（可能含 httpx URL/内部细节），详情在服务日志。
        await publish_run_message(run_id, {"type": "error", "message": "执行失败，请查看服务日志"})
        await update_run_status(run_id, "error")
        await _notify_session_changed(user_id, session_id)
        return {"run_id": run_id, "status": "error"}
    finally:
        # Postgres/sqlite checkpointer 持有打开的连接；必须在
        # 所有退出路径（完成、超时、取消、错误）关闭，否则每次 run 泄漏一个。
        await close_checkpointer(checkpointer)
        # run 结束即释放 buffer pubsub 连接（不依赖 WS 断开/60s idle 兜底），
        # 防 Redis 池（REDIS_POOL_SIZE=20）耗尽 → MaxConnectionsError。
        try:
            from broker import stop_buffer

            await stop_buffer(run_id)
        except Exception:
            logger.debug("stop_buffer failed for run %s", run_id, exc_info=True)

    # ── 提取产物 ──
    messages = result.get("messages", [])
    last_content = ""
    for m in reversed(messages):
        if hasattr(m, "content") and m.content:
            last_content = str(m.content)
            break

    # 输出上限截断提示：finish_reason=length 且有正文时，回答在句子中途被切断，
    # 需要让用户知道「还能继续生成」，而不是以为这就是完整答案。
    if getattr(graph, "_last_finish_reason", None) == "length" and last_content.strip():
        logger.warning(
            "[TASKS] Answer truncated by output limit (run=%s, %d chars)", run_id, len(last_content)
        )
        with contextlib.suppress(Exception):
            await publish_run_message(
                run_id,
                {
                    "type": "warning",
                    "code": "LLM_OUTPUT_TRUNCATED",
                    "message": "回答已达模型输出上限，内容可能不完整，可点击「继续生成」补全。",
                },
            )

    # OWASP LLM01 输出过滤：被投毒的文档可能诱导模型
    # 输出指令——标记以审计并发出警告事件。
    output_reasons = _flag_output(last_content)
    if output_reasons:
        logger.warning("[GUARD] model output flagged: %s", "; ".join(output_reasons))
        with contextlib.suppress(Exception):
            await publish_run_message(
                run_id,
                {
                    "type": "warning",
                    "message": "回答疑似包含注入指令，已记录",
                    "reasons": output_reasons,
                },
            )

    # OWASP LLM02：审计模型输出中的 PII，不修改原文。
    from rag.rag_pii import scan_pii

    pii_hits = scan_pii(last_content)
    if pii_hits:
        pii_counts = Counter(h["type"] for h in pii_hits)
        logger.warning("[GUARD] model output contains PII: %s", dict(pii_counts))
        with contextlib.suppress(Exception):
            await publish_run_message(
                run_id,
                {
                    "type": "warning",
                    "message": "回答疑似包含敏感信息（PII），已记录",
                    "reasons": [f"pii:{ptype}:{count}" for ptype, count in sorted(pii_counts.items())],
                },
            )

    pm_document = ""
    code = last_content
    review = ""
    for m in messages:
        if hasattr(m, "content") and isinstance(m.content, str):
            if "<pm_document>" in m.content:
                pm_document = m.content
            if "<review>" in m.content:
                review = m.content

    try:
        await update_run_result(
            run_id=run_id,
            pm_document=pm_document,
            code=code,
            review=review,
            approved=True,
            status="converged",
        )
        await _notify_session_changed(user_id, session_id)
    except Exception:
        # 成功路径的落库/通知失败不得逃逸 task（同 LLM 失败处理：标记 error）。
        logger.error("[TASKS] Failed to persist converged result (run=%s)", run_id, exc_info=True)
        with contextlib.suppress(Exception):
            await publish_run_message(run_id, {"type": "error", "message": "结果保存失败，请查看服务日志"})
        with contextlib.suppress(Exception):
            await update_run_status(run_id, "error")
        return {"run_id": run_id, "status": "error"}

    # ── 为最终消息附加下载链接 ──
    # 模型常以文件名引用生成文件但不带 URL；
    # 确定性地注入 /api/attachments 链接，使前端能够
    # 提供可用的下载。
    try:
        atts = await list_attachments_by_run(run_id)
        if atts:
            links = [
                f"[📥 {a.filename}](/api/attachments/{a.id})"
                for a in atts
            ]
            block = "\n\n" + "\n".join(f"- {lnk}" for lnk in links)
            msg = await get_messages(run_id)
            if msg:
                last = msg[-1]
                if not any(a.id in (last.content or "") for a in atts):
                    await update_message_content(last.id, (last.content or "") + block)
    except Exception:
        logger.warning("Failed to attach download links for run %s", run_id, exc_info=True)

    # ── 保存消息 ──（现由 agent_graph.py 的 save_response_action 处理）

    # ── 长期记忆 ──
    if session_id:
        await _save_output_memories(session_id, run_id, last_content, {})
        prev_msgs = await get_session_messages(session_id, exclude_run_id=run_id)
        if not prev_msgs:
            # 该会话的首次 run → 纳入 RAG 索引
            try:
                from rag.rag_pipeline import ingest_session_messages

                await ingest_session_messages(session_id, run_id, [{"content": requirement}], user_id=user_id)
            except Exception:
                logger.warning("RAG ingest failed for session %s", session_id)

    # ── 记录密钥使用 ──
    input_tokens = result.get("input_tokens", 0) or 0
    output_tokens = result.get("output_tokens", 0) or 0
    model_used = result.get("model", effective_model)
    try:
        provider = model_used.split("/")[0] if "/" in model_used else "deepseek"
        await log_key_usage(
            key_id=effective_api_key,
            user_id=user_id,
            run_id=run_id,
            provider=provider,
            model=model_used,
            tokens_prompt=input_tokens,
            tokens_completion=output_tokens,
        )
    except Exception:
        logger.warning("Failed to log key usage for run %s", run_id)

    await publish_run_message(
        run_id,
        {
            "type": "result",
            "status": "completed",
            "approved": True,
            "pm_document": pm_document,
            "code": code,
            "review": review,
        },
    )

    with contextlib.suppress(Exception):
        gc.collect()
    await asyncio.to_thread(log_memory_diff)
    logger.info("=== EXIT _run_agent_pipeline run=#%s | run=%s ===", _run_counter, run_id)
    return {"run_id": run_id, "status": "completed"}
