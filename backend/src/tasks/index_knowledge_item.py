"""异步资源索引 —— /api/knowledge-items/{id}/index 的 Celery worker 端。

将分块/嵌入/存储从 HTTP 请求中移出。
具备幂等性：写入前会清除该资源原有的分块，
因此重建索引不会遗留过期片段（分块 ID 是内容哈希 ——
否则文本变更会使旧数据行成为孤儿）。
"""

import asyncio
import os
import uuid
from contextlib import suppress
from typing import Any

from core.infra.logging_config import get_logger
from rag.rag_embedding import EMBEDDING_DIM

logger = get_logger(__name__)

# 索引任务正在处理某个知识条目时会写入的阶段。
# "done"/"failed" 属于终态，不得计入处理中（失败的索引
# 仍须能被巡检任务重试）。
_ACTIVE_INDEX_STAGES = frozenset({"parsing", "chunking", "contextual", "embedding", "storing"})
_HEARTBEAT_INTERVAL_SECONDS = max(
    5, int(os.environ.get("INDEX_HEARTBEAT_INTERVAL_SECONDS", "60"))
)


async def _renew_index_lease(knowledge_item_id: str, token: str) -> None:
    """任务运行期间周期性续期索引锁与进度 key，防止长耗时索引中途失锁/进度消失。"""
    from repository.index_progress import (
        INDEX_LOCK_RENEW_INTERVAL_SECONDS,
        refresh_index_lock,
        touch_index_progress,
    )

    interval = min(_HEARTBEAT_INTERVAL_SECONDS, INDEX_LOCK_RENEW_INTERVAL_SECONDS)
    while True:
        await asyncio.sleep(interval)
        refreshed = await refresh_index_lock(knowledge_item_id, token=token)
        if not refreshed:
            # 锁已过期并被其他任务接管：停止替他人续期，避免掩盖租约丢失。
            logger.warning("index: lease lost for %s", knowledge_item_id)
            return
        await touch_index_progress(knowledge_item_id)


def _is_pdf(storage_path: str) -> bool:
    """按扩展名判断是否为 PDF（供扫描件 OCR 兜底判断）。"""
    return str(storage_path).lower().endswith(".pdf")


def _chunk_unit_for(text: str) -> str:
    """按文本的语言特征选择分块口径（实现已收敛到 rag_index_config）。

    保留此别名是为了既有调用方/测试的兼容；新代码请直接用
    ``rag.rag_index_config.chunk_unit_for``。
    """
    from rag.rag_index_config import chunk_unit_for

    return chunk_unit_for(text)


async def is_index_in_flight(knowledge_item_id: str) -> bool:
    """当该资源似乎已有另一个索引任务在运行时返回 True。

    进度标记带有 10 分钟 TTL，因此崩溃的 worker 会自行释放标记；
    在此之前，重复索引（手动触发与定期扫描竞争）会被检测到，
    而不会造成重复嵌入。
    """
    from repository.index_progress import get_index_progress

    progress = await get_index_progress(knowledge_item_id)
    return progress is not None and progress.get("stage") in _ACTIVE_INDEX_STAGES


def _parser_config_changed(
    kb_parser_config: dict[str, Any] | None,
    live_parser: dict[str, Any] | None,
    parse_overrides: dict[str, Any] | None,
) -> bool:
    """知识库默认解析参数是否已变（决定本次产物是否过期）。

    本次索引使用条目自带的参数快照时，知识库默认参数被改动不影响结果。
    """
    # 知识库级解析参数变更表示全局索引口径已更新；即使本次任务带着
    # 旧条目快照，也必须放弃旧产物，避免新旧配置并存。
    return live_parser != kb_parser_config


async def _resolve_llm_generation_config(
    user_id: str, parser_config: dict[str, Any] | None
) -> dict[str, str] | None:
    """解析 QA/上下文前缀生成使用的对话模型配置（不得复用嵌入模型）。"""
    from repository.keys import get_api_key_for_model, get_llm_config

    text_model = (parser_config or {}).get("text_model")
    if isinstance(text_model, str) and text_model.strip():
        row = await get_api_key_for_model(text_model.strip(), user_id)
        if row is not None and row.get("api_key"):
            return {
                "api_key": str(row["api_key"]),
                "base_url": str(row.get("base_url") or ""),
                "model": text_model.strip(),
            }
    return await get_llm_config(user_id)


def _require_llm_generation_config(
    llm_cfg: dict[str, str] | None, feature: str
) -> None:
    """QA / 上下文前缀共用的前置校验：缺少密钥、模型或接入地址直接报错，绝不静默通过。"""
    if (
        not llm_cfg
        or not (llm_cfg.get("api_key") or "").strip()
        or not (llm_cfg.get("model") or "").strip()
        or not (llm_cfg.get("base_url") or "").strip()
    ):
        raise RuntimeError(
            f"已开启「{feature}」，但未配置可用的 LLM 密钥、模型或接入地址（base_url），"
            "请在模型管理中配置后重试"
        )


def _short_error(exc: Exception) -> str:
    """任务失败落库/推进度的错误摘要：只保留首行并截断，避免整段 SQL 泄漏到 UI。"""
    raw = str(exc).strip() or type(exc).__name__
    first_line = raw.splitlines()[0].strip()
    if "expected" in first_line and "dimensions" in first_line:
        return (
            f"嵌入模型输出的向量维度与系统要求的 {EMBEDDING_DIM} 维不一致，"
            "请更换嵌入模型或调整 EMBEDDING_DIM 后重建向量"
        )
    return first_line[:300]


async def _index_knowledge_item(
    knowledge_item_id: str,
    user_id: str,
    parse_overrides: dict[str, Any] | None = None,
    reuse_chunks: bool = False,
) -> dict[str, Any]:
    """带原子分布式锁的索引入口，防止并发触发重复解析/嵌入。

    ``parse_overrides`` 是本次索引要用的解析参数：导入时由接口保存到条目快照，
    重建索引/失败重试沿用同一份快照；为空时按知识库默认参数索引。
    """
    from repository.index_progress import acquire_index_lock, release_index_lock

    lock_token = uuid.uuid4().hex
    if not await acquire_index_lock(knowledge_item_id, token=lock_token):
        return {"indexed": False, "skipped": "in-flight"}
    heartbeat = asyncio.create_task(_renew_index_lease(knowledge_item_id, lock_token))
    try:
        return await _index_knowledge_item_locked(
            knowledge_item_id, user_id, parse_overrides, reuse_chunks
        )
    finally:
        heartbeat.cancel()
        with suppress(asyncio.CancelledError):
            await heartbeat
        await release_index_lock(knowledge_item_id, token=lock_token)


async def _index_knowledge_item_locked(
    knowledge_item_id: str,
    user_id: str,
    parse_overrides: dict[str, Any] | None = None,
    reuse_chunks: bool = False,
) -> dict[str, Any]:
    from rag.rag_embedding import EmbeddingProvider
    from rag.rag_store import PgVectorStore
    from repository.index_progress import set_index_progress
    from repository.keys import get_embedding_config
    from repository.knowledge_bases import get_kb
    from repository.knowledge_items import get_knowledge_item, set_knowledge_item_index_result

    knowledge_item = await get_knowledge_item(knowledge_item_id)
    if knowledge_item is None or knowledge_item.user_id != user_id:
        raise ValueError(f"knowledge_item {knowledge_item_id} not found or not owned by user")

    # 并发去重：手动触发与重建索引扫描（或 beat
    # 重叠）会清空并重写分块两次。进行中的 run 拥有该
    # 知识条目——静默跳过；调用方 UI 继续跟踪该 run 的进度。
    if await is_index_in_flight(knowledge_item_id):
        return {"indexed": False, "skipped": "in-flight"}

    try:
        # 不变量：向量写入必须归属知识库（rag_guard）。
        from rag.rag_guard import require_kb_binding
        kb_id = require_kb_binding(knowledge_item)

        # 按知识库绑定：同一知识库内的向量共享一个嵌入空间。
        kb = await get_kb(kb_id, user_id)
        kb_embed_model: str | None = getattr(kb, "embed_model", None) if kb else None
        kb_parser_config: dict[str, Any] | None = (
            (getattr(kb, "parser_config", None) or None) if kb else None
        )

        # 解析参数 → 强类型计划（非 dict 配置一律回落默认值，绝不因此失败）。
        # 条目参数快照（导入时确定）覆盖知识库默认值，
        # 保证「预览看到的分块就是入库的分块」，重建也与首次导入一致。
        from rag.rag_index_config import apply_plan_overrides, resolve_index_plan

        plan = apply_plan_overrides(
            resolve_index_plan(kb_parser_config), parse_overrides
        )
        contextual_enabled: bool = plan.contextual_retrieval
    except Exception as exc:
        logger.exception("index: setup failed for %s", knowledge_item_id)
        message = _short_error(exc)
        await set_knowledge_item_index_result(knowledge_item_id, False, message)
        await set_index_progress(knowledge_item_id, "failed", 0, message)
        raise

    async def _still_current() -> bool:
        """条目仍存在、仍绑定同一知识库且该库索引配置未变。

        在慢速解析/嵌入/写入的窗口内，条目可能已被删除、改绑到其他知识库，
        或知识库的嵌入模型/解析配置被修改——此时本次产物已过期，必须丢弃，
        避免把旧向量写回并误标 indexed=True。
        """
        live_item = await get_knowledge_item(knowledge_item_id)
        if live_item is None or live_item.user_id != user_id:
            return False
        if live_item.knowledge_base_id != kb_id:
            return False
        live_kb = await get_kb(kb_id, user_id)
        if live_kb is None:
            return False
        if getattr(live_kb, "embed_model", None) != kb_embed_model:
            return False
        live_parser = getattr(live_kb, "parser_config", None) or None
        return not _parser_config_changed(kb_parser_config, live_parser, parse_overrides)

    # 分块与向量解耦：归档包恢复导入 / 人工分块条目已持久化分块，
    # 这里只补齐缺失向量（失败可按 embedding IS NULL 断点续跑），绝不重新解析覆盖人工分块。
    use_existing_chunks = reuse_chunks or getattr(knowledge_item, "chunk_origin", "parsed") == "imported"
    if use_existing_chunks:
        async def _still_current_chunks() -> bool:
            live_item_now = await get_knowledge_item(knowledge_item_id)
            if live_item_now is None or live_item_now.user_id != user_id:
                return False
            if live_item_now.knowledge_base_id != kb_id:
                return False
            live_kb = await get_kb(kb_id, user_id)
            if live_kb is None:
                return False
            return getattr(live_kb, "embed_model", None) == kb_embed_model

        try:
            await set_index_progress(
                knowledge_item_id, "embedding", 20, "Embedding restored chunks..."
            )
            cfg = await get_embedding_config(
                user_id=user_id, preferred_model=kb_embed_model
            )
            if cfg is None or cfg["api_key"] is None:
                raise RuntimeError(
                    f"嵌入模型「{kb_embed_model or '默认嵌入模型'}」不可用，请在模型管理中启用后重试"
                )
            provider = EmbeddingProvider(
                api_key=cfg["api_key"],
                model=cfg["model"],
                base_url=cfg["base_url"],
            )
            store = PgVectorStore()
            total_count = await store.count_knowledge_item_chunks(
                knowledge_item_id, user_id
            )
            if total_count == 0:
                raise ValueError("归档条目没有可嵌入的分块")

            live_item_now = await get_knowledge_item(knowledge_item_id)
            live_name = (
                getattr(live_item_now, "name", None)
                if live_item_now is not None
                else None
            ) or knowledge_item.name
            title_prefix = (live_name or "").strip()
            after_id: str | None = None
            embedded_total = 0
            while True:
                if not await _still_current_chunks():
                    raise RuntimeError("条目或其知识库配置已变更，本次嵌入已取消")
                batch = await store.list_unembedded_knowledge_item_chunks(
                    knowledge_item_id, user_id, after_id=after_id, limit=256
                )
                if not batch:
                    break
                embed_inputs = [row["text"] for row in batch]
                if plan.title_index and title_prefix:
                    embed_inputs = [
                        f"# {title_prefix}\n{text_value}"
                        for text_value in embed_inputs
                    ]
                vectors = await provider.embed(embed_inputs)
                if not await _still_current_chunks():
                    raise RuntimeError("条目或其知识库配置已变更，本次嵌入已取消")
                updates: list[dict[str, Any]] = []
                for row, vector in zip(batch, vectors, strict=False):
                    meta = {
                        **(row.get("metadata") or {}),
                        "knowledge_item_id": knowledge_item.id,
                        "knowledge_item_name": live_name,
                        "embed_model": provider.model,
                    }
                    updates.append(
                        {
                            "id": row["id"],
                            "embedding": vector,
                            "embed_model": provider.model,
                            "metadata": meta,
                        }
                    )
                # 每批独立提交：中途失败时已完成批次保留，重试只补 embedding IS NULL 的分块。
                await store.update_chunk_embeddings(
                    updates, user_id=user_id, knowledge_item_id=knowledge_item.id
                )
                embedded_total += len(updates)
                after_id = batch[-1]["id"]
                pct = 20 + min(70, int(70 * embedded_total / max(total_count, 1)))
                await set_index_progress(
                    knowledge_item_id,
                    "embedding",
                    pct,
                    f"Embedding chunks {embedded_total}/{total_count}",
                )

            if not await _still_current_chunks():
                raise RuntimeError("条目或其知识库配置已变更，本次嵌入已取消")
            await set_knowledge_item_index_result(
                knowledge_item.id,
                True,
                None,
                raw_text_length=getattr(knowledge_item, "raw_text_length", None),
            )
            await set_index_progress(
                knowledge_item_id, "done", 100, "Indexing complete"
            )
            return {
                "indexed": True,
                "chunks": total_count,
                "reused_chunks": True,
            }
        except Exception as exc:
            # 不清理暂存分块：保留已写入内容与已补齐向量，供用户或巡检只重试缺失向量。
            message = _short_error(exc)
            await set_knowledge_item_index_result(knowledge_item_id, False, message)
            await set_index_progress(knowledge_item_id, "failed", 0, message)
            raise

    from rag.rag_document_parse import parse_document_text
    from rag.rag_guard import ALLOWED_INDEX_SOURCES, scan_document
    from rag.rag_parsing import extract_metadata

    try:
        # OWASP LLM08 来源白名单：仅已知的接入通道可建索引。
        if knowledge_item.source not in ALLOWED_INDEX_SOURCES:
            raise ValueError(
                f"knowledge_item source {knowledge_item.source!r} not allowed for indexing"
            )

        # 在慢速解析前写入进行中标记：关闭守卫窗口，避免
        # 并发触发重复建索引，而是看到当前任务。
        await set_index_progress(knowledge_item_id, "parsing", 10, "Extracting text...")

        async def _on_parse_progress(stage: str, pct: int, msg: str) -> None:
            await set_index_progress(knowledge_item_id, stage, pct, msg)

        # 预览与索引共用同一解析入口（PDF OCR / 内嵌图片 OCR / Office 表格结构化），
        # 保证「预览看到的文本」与「最终入库的文本」一致。
        raw_text_length: int | None = None
        parsed = await parse_document_text(
            knowledge_item.storage_path,
            user_id,
            plan,
            on_progress=_on_parse_progress,
        )
        text = parsed.text
        raw_text_length = len(text)

        # 文档级元数据提取（作者、日期、标题）——存入
        # 分块元数据，用于更丰富的引用与过滤。
        doc_metadata = await asyncio.to_thread(
            extract_metadata, knowledge_item.storage_path
        )

        # OWASP LLM08：在进入向量库前拒绝投毒/隐藏指令文本——
        # 被标记的知识条目不建索引，明确失败。
        reasons = scan_document(text)
        if reasons:
            raise ValueError(
                f"knowledge_item rejected by document guard: {'; '.join(reasons)}"
            )

        await set_index_progress(knowledge_item_id, "chunking", 30, "Chunking document...")

        cfg = await get_embedding_config(
            user_id=user_id, preferred_model=kb_embed_model
        )
        if cfg is None or cfg["api_key"] is None:
            # 知识库绑定的嵌入模型被禁用/删除时，get_embedding_config 不再
            # 跨向量空间回退；这里给出可直接展示给用户的中文原因。
            raise RuntimeError(
                f"嵌入模型「{kb_embed_model or '默认嵌入模型'}」不可用，请在模型管理中启用后重试"
            )

        # 分块：大小/重叠/分块条件统一来自 rag_index_config，与数据预览接口
        # 共用同一实现（预览看到的块就是入库的块）。
        from rag.rag_index_config import build_chunks

        chunk_stats: dict[str, Any] = {}
        chunks = await asyncio.to_thread(
            build_chunks,
            text,
            plan,
            f"knowledge_item:{knowledge_item.id}",
            chunk_stats,
        )
        if chunk_stats.get("truncated"):
            raise ValueError(
                f"文档分块数量超过上限 {chunk_stats.get('max_chunks', '')}，"
                "请增大分块大小或拆分文件后重新上传"
            )
        # 用户维护的知识条目标签随每个分块保存，使检索能够
        # 按标签过滤（存储的 tag_filter 腿）。
        knowledge_item_tags = [t.strip().lower() for t in (getattr(knowledge_item, "tags", None) or []) if t.strip()]
        base_chunk_tags = [list(c.tags) for c in chunks]
        if knowledge_item_tags:
            for c in chunks:
                c.tags = list(dict.fromkeys([*c.tags, *knowledge_item_tags]))

        # 处理方式 = 问答对提取：把分块改写成 Q/A 形式再嵌入，让检索命中
        # 用户真正会问的句子。生成失败时降级为原文分块（索引不因此失败）。
        if plan.processing_mode == "qa" and chunks:
            from rag.rag_qa import apply_qa_pairs, generate_qa_pairs

            llm_cfg = await _resolve_llm_generation_config(
                user_id, kb_parser_config
            )
            _require_llm_generation_config(llm_cfg, "问答对提取")
            await set_index_progress(
                knowledge_item_id, "chunking", 35, "Extracting Q&A pairs..."
            )
            qa_stats: dict[str, Any] = {}
            pairs = await generate_qa_pairs(
                [c.text for c in chunks],
                api_key=llm_cfg["api_key"] if llm_cfg else None,
                model=llm_cfg["model"] if llm_cfg else None,
                base_url=llm_cfg["base_url"] if llm_cfg else None,
                prompt_template=plan.qa_prompt or None,
                stats=qa_stats,
            )
            if qa_stats.get("failed_batches"):
                raise RuntimeError(
                    f"问答对提取失败：{qa_stats['failed_batches']}/{qa_stats.get('total_batches', '?')} "
                    f"个批次调用失败（{qa_stats.get('last_error') or '未知错误'}），已中止索引"
                )
            applied = apply_qa_pairs(chunks, pairs)
            if applied == 0:
                raise RuntimeError(
                    "问答对提取失败：LLM 未生成有效问答对，请检查模型配置与分块长度后重试"
                )

        # 上下文检索：在嵌入前为每个分块前置文档级上下文前缀。
        # 据 Anthropic 研究，检索准确率提升约 67%——
        # 向量在分块内容之外还捕获文档级语义。
        # 原始文本保存在元数据中，用于
        # 展示和 LLM 上下文注入。
        if contextual_enabled and chunks:
            from rag.rag_contextual import apply_context_prefixes, generate_context_prefixes

            llm_cfg = await _resolve_llm_generation_config(
                user_id, kb_parser_config
            )
            _require_llm_generation_config(llm_cfg, "上下文检索增强")
            await set_index_progress(knowledge_item_id, "chunking", 40, "Generating context prefixes...")
            chunk_texts = [c.text for c in chunks]
            # 对话补全必须使用用户配置的 LLM 模型，不能复用嵌入模型。
            ctx_stats: dict[str, Any] = {}
            prefixes = await generate_context_prefixes(
                document_text=text,
                chunk_texts=chunk_texts,
                api_key=llm_cfg["api_key"] if llm_cfg else "",
                model=llm_cfg["model"] if llm_cfg else None,
                base_url=llm_cfg["base_url"] if llm_cfg else None,
                stats=ctx_stats,
            )
            if ctx_stats.get("failed_batches"):
                raise RuntimeError(
                    f"上下文前缀生成失败：{ctx_stats['failed_batches']}/{ctx_stats.get('total_batches', '?')} "
                    f"个批次调用失败（{ctx_stats.get('last_error') or '未知错误'}），已中止索引"
                )
            if chunks and not any(p.strip() for p in prefixes):
                raise RuntimeError(
                    "上下文前缀生成失败：全部批次均未返回结果，请检查 LLM 模型配置与网络后重试"
                )
            apply_context_prefixes(chunks, prefixes)

        await set_index_progress(knowledge_item_id, "embedding", 50, "Generating embeddings...")

        provider = EmbeddingProvider(
            api_key=cfg["api_key"],
            model=cfg["model"],
            base_url=cfg["base_url"],
        )
        # 对齐 FastGPT「索引前缀标题」：仅向量化输入前置 `# 文档标题`，
        # 保留分块展示文本与检索摘要为原文，不污染引用内容。
        embed_inputs = [c.text for c in chunks]
        title_prefix = (getattr(knowledge_item, "name", "") or "").strip()
        if plan.title_index and title_prefix:
            embed_inputs = [f"# {title_prefix}\n{text_value}" for text_value in embed_inputs]
        embeddings = await provider.embed(embed_inputs)
        for idx, (chunk, emb) in enumerate(
            zip(chunks, embeddings, strict=False)
        ):
            chunk.embedding = emb
            # 记录产生该向量的模型——检索按模型分组，
            # 使混合模型语料不会跨向量空间比较。
            # 与已有元数据合并（apply_context_prefixes 可能已
            # 写入 original_text / context_prefix）。
            chunk.metadata = {
                **(chunk.metadata or {}),
                "knowledge_item_id": knowledge_item.id,
                "knowledge_item_name": knowledge_item.name,
                "embed_model": provider.model,
                "chunk_index": idx,
                "parse_engine": parsed.parse_engine,
                **{k: v for k, v in doc_metadata.items() if v},
            }

        # 并发重绑定的竞态防护：在慢速嵌入阶段，知识库绑定可能
        # 已变化，因此这些向量可能属于
        # 旧空间。与任务开始时的快照比较
        # 无法发现变化——应重新读取实时绑定。
        # 中止（明确失败）：失败终态使扫描任务使用新模型重试，
        # 使知识条目最终收敛到单一向量空间。
        if kb_id is not None and kb_embed_model is not None:
            kb_now = await get_kb(kb_id, user_id)
            live_model = getattr(kb_now, "embed_model", None) if kb_now else None
            if live_model is not None and live_model != provider.model:
                raise RuntimeError(
                    f"KB embed model changed to {live_model!r} mid-indexing; "
                    "discarding stale-space vectors"
                )

        await set_index_progress(knowledge_item_id, "storing", 80, "Storing vectors...")

        # 写入前守卫：条目已删 / 已改绑 / 知识库配置已变 → 直接放弃，不写向量。
        if not await _still_current():
            logger.warning(
                "index: aborting %s before storing — item/kb/config changed mid-index",
                knowledge_item_id,
            )
            await set_index_progress(
                knowledge_item_id, "failed", 0, "条目或其知识库配置已变更，本次索引已取消"
            )
            await set_knowledge_item_index_result(knowledge_item_id, False, None)
            return {"indexed": False, "skipped": "stale"}

        # 慢速嵌入期间用户可能修改了标签或重命名：写入前读取实时值，
        # 避免刚更新完又被在飞索引任务写回旧标签/旧文件名。
        live_item = await get_knowledge_item(knowledge_item.id)
        if live_item is None:
            await set_index_progress(
                knowledge_item_id, "failed", 0, "条目已删除，本次索引已取消"
            )
            await set_knowledge_item_index_result(knowledge_item_id, False, None)
            return {"indexed": False, "skipped": "stale"}
        live_tags = [
            t.strip().lower()
            for t in (getattr(live_item, "tags", None) or [])
            if t.strip()
        ]
        live_name = getattr(live_item, "name", None) or knowledge_item.name
        for i, chunk in enumerate(chunks):
            base_tags = base_chunk_tags[i] if i < len(base_chunk_tags) else []
            chunk.tags = list(dict.fromkeys([*base_tags, *live_tags]))
            chunk.metadata = {
                **(chunk.metadata or {}),
                "knowledge_item_name": live_name,
            }

        store = PgVectorStore()
        # 同一事务内删除旧块并分批写入新块：重建期间检索不会出现空窗，
        # 进程硬杀也不会留下「已索引但零分块」的半成品状态。
        await store.add(
            chunks, user_id=user_id, replace_knowledge_item_id=knowledge_item.id
        )

        # 写入后复核：若删除/改绑恰好发生在写入窗口内，回滚本次写入的分块，
        # 避免留下孤儿向量或把已失效条目误标为已索引。
        if not await _still_current():
            logger.warning(
                "index: rolling back %s — item/kb/config changed during store",
                knowledge_item_id,
            )
            await store.clear_knowledge_item(knowledge_item.id)
            await set_index_progress(
                knowledge_item_id, "failed", 0, "条目或其知识库配置已变更，本次索引已取消"
            )
            await set_knowledge_item_index_result(knowledge_item_id, False, None)
            return {"indexed": False, "skipped": "stale"}

        await set_knowledge_item_index_result(
            knowledge_item.id, True, None, raw_text_length=raw_text_length
        )

        await set_index_progress(knowledge_item_id, "done", 100, "Indexing complete")
        return {"indexed": True, "chunks": len(chunks)}
    except Exception as exc:
        # 失败时清理旧分块：条目状态已变为未索引，旧向量不得继续被检索命中。
        try:
            await PgVectorStore().clear_knowledge_item(knowledge_item_id)
        except Exception:
            logger.exception("index: clearing stale chunks failed for %s", knowledge_item_id)
        # 持久化失败终态（Redis 进度仅有 10 分钟 TTL——
        # 刷新后 UI 必须显示 "failed"，而不是
        # 静默回退到 "未索引"）。
        message = _short_error(exc)
        await set_knowledge_item_index_result(knowledge_item_id, False, message)
        await set_index_progress(knowledge_item_id, "failed", 0, message)
        raise
