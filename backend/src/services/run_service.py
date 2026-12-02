"""RunService —— 编排 run 的创建、续写和生命周期。

将 HTTP 路由（routers/runs.py）与 run 编排逻辑
（tasks/*、repository/*、broker.py）解耦。路由层变为轻量的
HTTP 适配器；RunService 承载业务流程。
"""
from __future__ import annotations

import asyncio
import contextlib
import os
import time
from typing import Any, cast

from broker import buffer_run_messages, publish_user_event
from core.config import load_config
from core.infra.logging_config import get_logger
from repository import (
    create_session,
    get_messages,
    get_run,
    get_run_for_user,
    get_runs,
    get_runs_for_user,
    get_session,
    save_message,
    update_run_status,
    update_session_kbs,
    update_session_title,
)

from services.run_resolve import resolve_credentials
from services.run_serializers import serialize_run
from services.text_utils import parse_json_list

logger = get_logger(__name__)

# "thread"（默认，进程内 asyncio.create_task，适合 dev）| "celery"（走 worker）
RUN_DISPATCH = os.environ.get("RUN_DISPATCH", "thread")


class RunService:
    """run 创建与生命周期的业务逻辑门面。

    调用方（HTTP 路由）负责：
      - HTTP 请求/响应的封装
      - 认证（提取 user_id）
      - WebSocket 生命周期

    RunService 负责其余一切：
      - session 管理（创建 / 查找）
      - 从密钥库解析 API Key
      - run 持久化
      - Redis 缓冲区订阅
      - 后台任务派发
    """

    def __init__(self) -> None:
        # In-process task registry (thread mode) — run_id → asyncio.Task.
        self._tasks: dict[str, asyncio.Task[Any]] = {}

    def _register_task(self, run_id: str, task: asyncio.Task[Any]) -> None:
        self._tasks[run_id] = task
        task.add_done_callback(lambda _t: self._tasks.pop(run_id, None))

    async def create_run(
        self,
        requirement: str,
        session_id: str | None,
        user_id: str,
        key_id: str | None = None,
        model: str | None = None,
        parent_run_id: str | None = None,
        attachment_ids: list[str] | None = None,
        prompt_id: str | None = None,
        knowledge_base_ids: list[str] | None = None,
    ) -> dict[str, Any]:
        """创建 run、解析凭据、订阅缓冲区并派发流水线。

        返回包含 ``run_id``、``session_id``、``status`` 的字典。
        """
        from repository import create_run as db_create_run

        requirement = requirement.strip()
        config = load_config()

        # ── Session ─────────────────────────────────────────────────
        if session_id is None:
            sess = await create_session(
                title=requirement[:64],
                user_id=user_id,
                kind="normal",
                knowledge_base_ids=knowledge_base_ids,
            )
            session_id = sess.id
        else:
            existing_sess = await get_session(session_id)
            if existing_sess is None:
                logger.warning("session_id=%s not found, creating new session", session_id)
                sess = await create_session(
                    title=requirement[:64],
                    user_id=user_id,
                    kind="normal",
                    knowledge_base_ids=knowledge_base_ids,
                )
                session_id = sess.id
            elif existing_sess.user_id != user_id:
                # 归属校验：禁止向他人会话追加 run（跨用户写）。
                raise ValueError("无权访问该对话")
            elif knowledge_base_ids is not None:
                # 会话内切换知识库后立即提问：先落库再检索，避免本轮仍用旧范围。
                await update_session_kbs(session_id, knowledge_base_ids)

        # ── 密钥解析 ──────────────────────────────────────────
        effective_model = model or config.model
        api_key, api_base, image_model = await resolve_credentials(
            user_id, effective_model, key_id=key_id
        )

        if not api_key:
            raise ValueError("请先在设置中配置 API Key")

        # ── 持久化 run ─────────────────────────────────────────────
        try:
            req_versions: list[str] | None = None
            if parent_run_id:
                # 仅继承本人会话内的 parent run，拒绝跨用户引用。
                parent = await get_run_for_user(parent_run_id, user_id)
                if parent:
                    # 版本列表包含当前 requirement（增强链）。
                    # parent_versions 若存在，已以 parent.requirement 结尾，
                    # 因此只需追加本次 run 的 requirement。首次编辑时
                    # parent_versions 为空——用 parent.requirement（即
                    # 上一版本）作为种子，避免历史丢失或重复。
                    parent_versions = parse_json_list(parent.requirement_versions)
                    base = parent_versions if parent_versions else [parent.requirement]
                    req_versions = base + [requirement]
            run_id = await db_create_run(
                requirement,
                session_id=session_id,
                parent_run_id=parent_run_id,
                requirement_versions=req_versions,
            )
        except Exception as e:
            logger.error("Failed to create run: %s", e, exc_info=True)
            raise

        # ── 跨客户端同步 ─────────────────────────────────────────
        # 发消息（新 run）后广播会话更新：其他浏览器/端收到事件即失效并
        # 重拉会话列表（创建时的会话 updated/run 数变化）。fail-open。
        await publish_user_event(
            user_id,
            {
                "type": "session.updated",
                "session_id": session_id,
                "ts": int(time.time()),
            },
        )

        # ── 绑定预上传附件 ─────────────────────────────
        # 预上传文件（POST /api/attachments）带 session_id 但没有
        # run_id；在此绑定，使管线能够注入下载链接。
        if attachment_ids:
            try:
                from repository.attachments import bind_attachments_to_run

                await bind_attachments_to_run(attachment_ids, run_id, session_id, user_id)
                logger.info(
                    "Attachments bound | run=%s | requested=%d",
                    run_id, len(attachment_ids),
                )
            except Exception:
                logger.exception("Failed to bind attachments for run=%s", run_id)

        # ── 持久化用户消息 ─────────────────────────────────────
        # 用户问题落库 chat_messages；已存在则跳过（幂等）。
        try:
            await save_message(
                run_id=run_id,
                role="user",
                agent_name="我",
                content=requirement,
                round_number=1,
            )
        except Exception:
            logger.warning("Failed to persist user message for run %s", run_id)

        # ── 更新会话时间戳 ────────────────────────────────
        # 尽力更新时间戳（刷新 updated_at 用于会话列表排序）：失败不影响建 run。
        try:
            existing_sess = await get_session(session_id)
            if existing_sess:
                await update_session_title(session_id, existing_sess.title)
        except Exception:
            logger.debug("Session timestamp refresh failed for %s", session_id, exc_info=True)

        # ── Redis 缓冲（在任务启动前订阅）───────────
        try:
            await buffer_run_messages(run_id)
        except Exception:
            logger.warning("Redis buffer setup failed for run %s; continuing without buffer", run_id, exc_info=True)

        # ── 分派管线 ───────────────────────────────────────
        try:
            if RUN_DISPATCH == "celery":
                from tasks import registry as _reg

                _reg.run_agent.delay(
                    requirement=requirement, run_id=run_id, session_id=session_id,
                    api_key=api_key, api_base=api_base,
                    model=effective_model, user_id=user_id,
                    prompt_id=prompt_id,
                )
                logger.info("Task -> celery | run=%s", run_id)
                return {"run_id": run_id, "status": "pending", "session_id": session_id}

            # thread 模式：进程内后台任务
            from tasks import _run_agent_pipeline

            task = asyncio.create_task(
                _run_agent_pipeline(
                    requirement=requirement,
                    run_id=run_id,
                    session_id=session_id,
                    api_key=api_key,
                    api_base=api_base,
                    model=effective_model,
                    user_id=user_id,
                    image_model=image_model,
                    prompt_id=prompt_id,
                )
            )
            self._register_task(run_id, task)
            logger.info(
                "Task started (thread) | run_id=%s | session_id=%s | model=%s",
                run_id, session_id, effective_model,
            )
        except Exception:
            logger.exception("Failed to start agent task for run=%s", run_id)
            await update_run_status(run_id, "error")
            raise

        return {"run_id": run_id, "status": "pending", "session_id": session_id}

    async def continue_run(
        self,
        content: str,
        session_id: str | None,
        user_id: str,
        thinking: str | None = None,
        model: str | None = None,
        question: str | None = None,
    ) -> dict[str, Any]:
        """Create a continuation run ("继续生成") — streams raw LLM output.

        Unlike ``create_run``, this bypasses the LangGraph pipeline and
        runs the completion directly in the uvicorn process via
        ``_complete_pipeline``. ``model`` is the model the user had selected
        in the conversation (falls back to the configured default model);
        ``question`` is the original user message the interrupted draft
        answers — needed by prefix/partial mechanisms for a seamless
        in-place continuation.
        """
        from repository import create_run as db_create_run

        config = load_config()

        # ── Session ─────────────────────────────────────────────────
        if session_id is None:
            title = (content or "续写")[:64]
            sess = await create_session(title=title, user_id=user_id)
            session_id = sess.id
        else:
            existing_sess = await get_session(session_id)
            if existing_sess is None:
                raise ValueError("会话不存在")
            if existing_sess.user_id != user_id:
                # 归属校验：禁止在他人会话中发起续写（跨用户写）。
                raise ValueError("无权访问该对话")

        # ── 密钥解析 ──────────────────────────────────────────
        effective_model = model or config.model
        api_key, api_base, image_model = await resolve_credentials(
            user_id, effective_model, tolerate_vault_errors=True
        )

        if not api_key:
            raise ValueError("请先在设置中配置 API Key")

        if image_model:
            raise ValueError("图片生成模型不支持继续生成")

        # ── 持久化 run ─────────────────────────────────────────────
        run_id = await db_create_run(content, session_id=session_id)

        # ── 持久化用户消息 ─────────────────────────────────────
        # 只要有消息就入库：续写 run 的用户消息 = 原问题（question）——
        # 视图显示「原问题 + 续写回答」，而非半截文本当问题。
        try:
            await save_message(
                run_id=run_id,
                role="user",
                agent_name="我",
                content=(question or content).strip() or content,
                round_number=1,
            )
        except Exception:
            logger.warning("Failed to persist user message for continuation run %s", run_id)

        # ── Redis buffer ────────────────────────────────────────────
        try:
            await buffer_run_messages(run_id)
        except Exception:
            logger.warning("Redis buffer setup failed for run %s; continuing without buffer", run_id, exc_info=True)

        # ── 分派后台管线 ────────────────────────────
        if RUN_DISPATCH == "celery":
            from tasks import registry as _reg

            _reg.complete_agent.delay(
                content=content, run_id=run_id, api_key=api_key,
                api_base=api_base, model=effective_model, thinking=thinking,
                question=question,
            )
            logger.info("Complete -> celery | run=%s", run_id)
            return {"run_id": run_id, "status": "running", "session_id": session_id}

        async def _run_pipeline() -> Any:
            try:
                from tasks import _complete_pipeline

                await _complete_pipeline(
                    content=content,
                    run_id=run_id,
                    api_key=api_key,
                    api_base=api_base,
                    model=effective_model,
                    thinking=thinking,
                    question=question,
                )
            except asyncio.CancelledError:
                logger.warning("Complete pipeline cancelled for run=%s", run_id)
                await update_run_status(run_id, "cancelled")
            except Exception:
                logger.exception("Complete pipeline failed for run=%s", run_id)
                await update_run_status(run_id, "error")

        task = asyncio.create_task(_run_pipeline())
        self._register_task(run_id, task)

        return {"run_id": run_id, "status": "running", "session_id": session_id}

    async def cancel_run(self, run_id: str, user_id: str | None = None) -> dict[str, Any]:
        """取消进行中的 run —— 将取消操作传播到 LLM 流。

        线程模式：``task.cancel()`` 展开 await 链并中止上游
        httpx 请求；流水线将 run 标记为 ``cancelled``。
        Celery 模式：尽力撤销（不做强制终止）。

        给定 ``user_id`` 时，通过 run 所属的 session 校验所有权 ——
        调用方无权访问的 run 会返回 ``not_found``（绝不泄露其存在，
        也绝不取消他人的任务）。
        """
        if user_id:
            run = await get_run_for_user(run_id, user_id)
            if run is None:
                return {"run_id": run_id, "status": "not_found", "cancelled": False}

        if RUN_DISPATCH == "celery":
            try:
                from broker import celery_app

                cast(Any, celery_app).control.revoke(run_id, terminate=False)
                await update_run_status(run_id, "cancelled")
                return {"run_id": run_id, "status": "cancelled", "cancelled": True}
            except Exception:
                logger.exception("Failed to revoke celery task run=%s", run_id)
                return {"run_id": run_id, "status": "pending", "cancelled": False}

        task = self._tasks.get(run_id)
        if task is None or task.done():
            run = await get_run(run_id)
            return {
                "run_id": run_id,
                "status": run.status if run else "not_found",
                "cancelled": False,
            }
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError, Exception):
            await task
        await update_run_status(run_id, "cancelled")
        return {"run_id": run_id, "status": "cancelled", "cancelled": True}

    async def get_run(self, run_id: str, user_id: str | None = None) -> dict[str, Any] | None:
        """按 id 获取单个 run，可选地校验 session 所有权。

        给定 ``user_id`` 时，对于 session 属于其他用户的 run，
        ``get_run_for_user`` 返回 None —— 调用方无法区分
        “不存在”与“无权访问”（不泄露存在性）。
        """
        if user_id:
            run = await get_run_for_user(run_id, user_id)
        else:
            run = await get_run(run_id)
        if run is None:
            return None
        messages = await get_messages(run_id)
        return serialize_run(run, messages)

    async def list_runs(self, limit: int = 20, user_id: str | None = None) -> list[dict[str, Any]]:
        """列出最近的 run，可选地限定为某个用户自己的 session。

        给定 ``user_id`` 时，仅返回 session 属于该用户的 run
        （``project_runs`` 没有 user_id 列）。
        """
        if user_id:
            runs = await get_runs_for_user(user_id, limit=min(limit, 100))
        else:
            runs = await get_runs(limit=min(limit, 100))
        return [serialize_run(r) for r in runs]


# Singleton for convenience (stateless service)
run_service = RunService()

__all__ = ["RunService", "run_service"]
