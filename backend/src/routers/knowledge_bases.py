"""知识库 API 路由 —— 多知识库隔离的 CRUD 操作。"""

from typing import Any, Literal

from auth import get_user_id
from core.audit import log_audit
from core.error_codes import ErrorCode, error_response
from core.infra.logging_config import get_logger
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from pydantic.alias_generators import to_camel
from repository.knowledge_bases import (
    assign_knowledge_item_to_kb,
    assign_knowledge_items_to_kb_batch,
    change_indexing_config,
    count_knowledge_items_by_kb,
    create_kb,
    delete_kb,
    get_kb,
    list_kbs,
    update_kb,
)

logger = get_logger(__name__)
router = APIRouter(tags=["knowledge-bases"])


class KBParserConfig(BaseModel):
    """(重新)索引时应用的分块参数 —— 仅包含引擎实际支持的字段。"""

    model_config = {"alias_generator": to_camel, "populate_by_name": True}

    chunk_size: int = Field(default=512, ge=50, le=2000)
    overlap: int = Field(default=64, ge=0, le=500)
    contextual_retrieval: bool = Field(default=False)
    # 会改变解析/向量结果的索引增强开关：
    # title_index: 向量化输入前置 `# 文档标题`（对齐 FastGPT indexPrefixTitle）；
    # image_index: 识别 OOXML 文档内嵌图片并并入正文（OCR）。
    title_index: bool = Field(default=False)
    image_index: bool = Field(default=False)
    # ---- 导入向导第 2 步的解析参数 ----
    # 以下字段都会改变解析与分块结果，因此保留在索引签名里：
    # 改动后会重建该库已有向量。
    # PDF 增强解析：显式走 OCR 解析 PDF（扫描件/图片版文档），取代
    # 原先「抽不出文字才 OCR」的隐式兜底。
    pdf_enhanced_parsing: bool = Field(default=False)
    # 处理方式：分块存储（chunk）或问答对提取（qa）。
    processing_mode: Literal["chunk", "qa"] = Field(default="chunk")
    # 分块条件：原文长度大于阈值 / 超过模型上下文 70% / 强制分块。
    chunk_condition: Literal["length", "model_pct", "force"] = Field(default="length")
    chunk_length_threshold: int = Field(default=1000, ge=1, le=100_000)
    # 知识库级模型选择与头像保存在 parser_config JSON 中，避免为展示配置
    # 引入数据库迁移；空值表示“跟随对话模型 / 未配置 / 默认图标”。
    text_model: str | None = Field(default=None, max_length=255)
    image_model: str | None = Field(default=None, max_length=255)
    # 头像与模型选择一样只是展示配置，不参与向量空间；前端上传图片会
    # 先缩放到 64×64 再转为 data URL，远小于这里的上限。
    avatar: str | None = Field(default=None, max_length=200_000)


class KBItem(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    id: str
    name: str
    description: str = ""
    embed_model: str | None = None
    parser_config: dict[str, Any] | None = None
    knowledge_item_count: int = 0
    created_at: str
    updated_at: str


class KBCreateIn(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    name: str = Field(min_length=1, max_length=256)
    description: str | None = Field(default=None, max_length=10000)
    embed_model: str = Field(min_length=1, max_length=255)
    parser_config: KBParserConfig | None = None


class KBUpdateIn(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    name: str | None = Field(default=None, min_length=1, max_length=256)
    description: str | None = Field(default=None, max_length=10000)
    embed_model: str | None = Field(default=None, min_length=1, max_length=255)
    parser_config: KBParserConfig | None = None


class AssignKBIn(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    knowledge_base_id: str | None


class AssignKBBatchIn(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    knowledge_item_ids: list[str] = Field(..., min_length=1, max_length=500)
    knowledge_base_id: str


async def _sanitize_parser_config(
    user_id: str, config: dict[str, Any] | None
) -> dict[str, Any] | None:
    """剔除指向已不存在模型的文本/图片理解模型配置。

    模型被改名或删除后，``parser_config`` 里的旧 ID 会让详情页显示一个
    不可用的模型。读取时做一次存在性校验，避免把悬空引用回传给前端；
    写路径（模型更新/删除）由 keys 仓储负责级联清理。
    """
    if not config:
        return config
    refs = [key for key in ("text_model", "image_model") if config.get(key)]
    if not refs:
        return config
    from routers.models import get_user_models

    valid = {model.id for model in await get_user_models(user_id)}
    cleaned = dict(config)
    for key in refs:
        if cleaned.get(key) not in valid:
            cleaned.pop(key, None)
    return cleaned


def _to_item(
    kb: Any,
    knowledge_item_count: int = 0,
    parser_config: dict[str, Any] | None = None,
) -> KBItem:
    return KBItem(
        id=kb.id,
        name=kb.name,
        description=kb.description or "",
        embed_model=getattr(kb, "embed_model", None),
        parser_config=(
            parser_config
            if parser_config is not None
            else getattr(kb, "parser_config", None)
        ),
        knowledge_item_count=knowledge_item_count,
        created_at=kb.created_at.isoformat() if kb.created_at else "",
        updated_at=kb.updated_at.isoformat() if kb.updated_at else "",
    )


async def _validate_embed_model(user_id: str, model: str) -> None:
    """确保该模型已在用户某个激活的 Key 上声明（type=embedding）。

    知识库中的向量必须共享同一个嵌入空间 —— 绑定未知或非嵌入模型会
    在无形中污染检索结果。
    """
    from routers.models import embedding_model_ids, get_user_models

    valid = embedding_model_ids(await get_user_models(user_id))
    if model not in valid:
        raise error_response(
            ErrorCode.INVALID_REQUEST,
            detail="嵌入模型不可用：请先在 API 管理中配置该模型的嵌入能力",
        )


async def _apply_indexing_change(
    kb_id: str,
    user_id: str,
    embed_model: str | None = None,
    parser_config: dict[str, Any] | None = None,
) -> int:
    """应用需要重建索引的配置变更（模型和/或分块参数）。

    当任一参数变化时，会清除并重新排队该知识库已索引的资源。返回
    进入重建队列的资源数量（未变化时返回 0）。采用后写覆盖策略：
    在重建过程中再次应用只会重新标记为失效。
    """
    updated, affected = await change_indexing_config(
        kb_id, user_id, embed_model=embed_model, parser_config=parser_config
    )
    if updated is None:
        raise HTTPException(status_code=404, detail="知识库不存在")
    if not affected:
        return 0

    from rag.rag_store import PgVectorStore
    from repository.knowledge_items import (
        get_knowledge_item,
        prepare_knowledge_item_index_retry,
        set_knowledge_item_index_result,
    )
    from tasks.registry import index_knowledge_item as index_knowledge_item_task

    # 归档恢复的分块由导入内容定义，不能因模型/分块配置变更被清空：
    # 它们只需按新模型重新嵌入（索引任务识别 chunk_origin=imported 后走复用分支）。
    clear_ids: list[str] = []
    for item_id in affected:
        item_row = await get_knowledge_item(item_id)
        if getattr(item_row, "chunk_origin", "parsed") != "imported":
            clear_ids.append(item_id)
    if clear_ids:
        await PgVectorStore().clear_knowledge_items(clear_ids)
    queued = 0
    for knowledge_item_id in affected:
        # 先进入持久化 queued 状态，再入队；入队失败显式落失败原因，
        # 让 UI 可见并由 reindex_sweep 按退避自动补偿，而不是永久停在未索引。
        await prepare_knowledge_item_index_retry(knowledge_item_id)
        try:
            index_knowledge_item_task.delay(knowledge_item_id, user_id)
            queued += 1
        except Exception:  # noqa: BLE001 — 单条 broker 入队失败不拖垮整次配置更新
            logger.exception(
                "KB config change enqueue failed | user=%s | kb=%s | knowledge_item=%s",
                user_id, kb_id, knowledge_item_id,
            )
            await set_knowledge_item_index_result(
                knowledge_item_id, False, "索引任务排队失败，请稍后重试"
            )
    logger.info(
        "KB indexing config changed | user=%s | kb=%s | reindexing=%d | queued=%d",
        user_id, kb_id, len(affected), queued,
    )
    return queued


@router.get("/api/knowledge-bases", response_model=list[KBItem])
async def list_knowledge_bases(request: Request) -> Any:
    """列出当前用户的知识库。"""
    user_id = get_user_id(request)
    kbs = await list_kbs(user_id)
    knowledge_item_counts = await count_knowledge_items_by_kb(user_id)
    return [
        _to_item(
            kb,
            knowledge_item_counts.get(kb.id, 0),
            await _sanitize_parser_config(
                user_id, getattr(kb, "parser_config", None)
            ),
        )
        for kb in kbs
    ]


@router.get("/api/knowledge-bases/{kb_id}", response_model=KBItem)
async def get_knowledge_base(kb_id: str, request: Request) -> Any:
    """获取单个知识库详情（详情页头部与配置栏使用）。"""
    user_id = get_user_id(request)
    kb = await get_kb(kb_id, user_id)
    if kb is None:
        raise HTTPException(status_code=404, detail="知识库不存在")
    counts = await count_knowledge_items_by_kb(user_id)
    return _to_item(
        kb,
        counts.get(kb.id, 0),
        await _sanitize_parser_config(
            user_id, getattr(kb, "parser_config", None)
        ),
    )


@router.post("/api/knowledge-bases", response_model=KBItem, status_code=201)
async def create_knowledge_base(req: KBCreateIn, request: Request) -> Any:
    """创建绑定到某个嵌入模型的新知识库（必需）。"""
    user_id = get_user_id(request)
    name = req.name.strip()[:256]
    if not name:
        raise error_response(ErrorCode.INVALID_REQUEST, detail="知识库名称不能为空")
    await _validate_embed_model(user_id, req.embed_model)
    kb = await create_kb(
        user_id,
        name,
        req.description or "",
        embed_model=req.embed_model,
        parser_config=(
            req.parser_config.model_dump(exclude_none=True)
            if req.parser_config
            else None
        ),
    )
    logger.info(
        "KB created | user=%s | kb=%s | embed_model=%s",
        user_id, kb.id, req.embed_model,
    )
    return _to_item(kb)


@router.put("/api/knowledge-bases/{kb_id}", response_model=KBItem)
async def update_knowledge_base(kb_id: str, req: KBUpdateIn, request: Request) -> Any:
    """更新知识库的名称/描述和/或索引配置。

    更改 embed_model 或 parser_config 会使知识库的向量失效：
    资源被重置为未索引状态、分块被清除，并排队重建索引任务
    （即发即弃，fire-and-forget）。
    """
    user_id = get_user_id(request)
    name = req.name.strip()[:256] if req.name is not None else None
    if req.name is not None and not name:
        raise error_response(ErrorCode.INVALID_REQUEST, detail="知识库名称不能为空")
    if req.embed_model is not None or req.parser_config is not None:
        if req.embed_model is not None:
            await _validate_embed_model(user_id, req.embed_model)
        await _apply_indexing_change(
            kb_id,
            user_id,
            embed_model=req.embed_model,
            parser_config=(
                req.parser_config.model_dump(exclude_unset=True)
                if req.parser_config
                else None
            ),
        )
    kb = await update_kb(kb_id, user_id, name=name, description=req.description)
    if kb is None:
        raise HTTPException(status_code=404, detail="知识库不存在")
    counts = await count_knowledge_items_by_kb(user_id)
    return _to_item(
        kb,
        counts.get(kb.id, 0),
        await _sanitize_parser_config(user_id, getattr(kb, "parser_config", None)),
    )


@router.delete("/api/knowledge-bases/{kb_id}")
async def delete_knowledge_base(kb_id: str, request: Request) -> Any:
    """删除知识库（清除向量、重置 indexed 标记，然后置空）。"""
    user_id = get_user_id(request)
    # 在置空知识条目绑定前，先清空向量分块并重置索引标记。
    from rag.rag_store import PgVectorStore
    from repository.knowledge_items import list_knowledge_item_ids_by_kb, set_knowledge_item_index_result

    knowledge_item_ids = await list_knowledge_item_ids_by_kb(kb_id, user_id)
    if knowledge_item_ids:
        await PgVectorStore().clear_knowledge_items(knowledge_item_ids)
        for aid in knowledge_item_ids:
            await set_knowledge_item_index_result(aid, False, None)
    deleted = await delete_kb(kb_id, user_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="知识库不存在")
    return {"deleted": True}


async def _invalidate_after_kb_change(
    knowledge_item_ids: list[str],
    target_kb_id: str | None,
    user_id: str,
) -> None:
    """归属变更（换库/取消归属）后失效旧向量，避免跨嵌入空间污染检索。

    仅处理已有索引结果（已索引或曾失败）的条目：清理分块、重置 indexed 标记；
    原本已索引的文档迁入新知识库时自动重新入队重建索引。
    """
    if not knowledge_item_ids:
        return

    from rag.rag_store import PgVectorStore
    from repository.knowledge_items import (
        get_knowledge_item_for_user,
        set_knowledge_item_index_result,
    )

    affected: list[str] = []
    requeue: list[str] = []
    for aid in knowledge_item_ids:
        item = await get_knowledge_item_for_user(aid, user_id)
        if item is None:
            continue
        was_indexed = bool(getattr(item, "indexed", False))
        had_error = bool(getattr(item, "index_error", None))
        if not (was_indexed or had_error):
            continue
        affected.append(aid)
        if (
            was_indexed
            and target_kb_id is not None
            and getattr(item, "knowledge_item_type", None) == "document"
        ):
            requeue.append(aid)

    if not affected:
        return

    await PgVectorStore().clear_knowledge_items(affected)
    for aid in affected:
        await set_knowledge_item_index_result(aid, False, None)

    if not requeue:
        return
    from repository.knowledge_items import prepare_knowledge_item_index_retry
    from tasks.registry import index_knowledge_item as index_knowledge_item_task

    for aid in requeue:
        await prepare_knowledge_item_index_retry(aid)
        try:
            index_knowledge_item_task.delay(aid, user_id)
        except Exception:
            # 入队失败不回滚归属：写明确失败原因，定期巡检会按退避补建。
            logger.exception("归属变更后重新入队索引失败 | knowledge_item=%s", aid)
            await set_knowledge_item_index_result(
                aid, False, "索引任务排队失败，请稍后重试"
            )


@router.post("/api/knowledge-items/{knowledge_item_id}/assign-kb")
async def assign_knowledge_item_kb(knowledge_item_id: str, req: AssignKBIn, request: Request) -> Any:
    """将资源分配给知识库（传 null 则取消分配）。

    归属变化时失效旧向量；已索引文档迁入新知识库会自动重建索引。
    """
    from repository.knowledge_items import get_knowledge_item_for_user

    user_id = get_user_id(request)
    before = await get_knowledge_item_for_user(knowledge_item_id, user_id)
    success = await assign_knowledge_item_to_kb(knowledge_item_id, req.knowledge_base_id, user_id)
    if not success:
        raise HTTPException(status_code=404, detail="知识条目或知识库不存在")
    if before is not None and before.knowledge_base_id != req.knowledge_base_id:
        await _invalidate_after_kb_change(
            [knowledge_item_id], req.knowledge_base_id, user_id
        )
    return {"assigned": True}


@router.post("/api/knowledge-items/assign-kb/batch")
async def assign_knowledge_items_kb_batch(req: AssignKBBatchIn, request: Request) -> Any:
    """在单个事务中将多个资源分配给同一个知识库。

    单个资源的归属校验失败会被跳过（非致命）并上报。
    """
    user_id = get_user_id(request)
    try:
        result = await assign_knowledge_items_to_kb_batch(
            req.knowledge_item_ids, req.knowledge_base_id, user_id
        )
    except LookupError:
        # 底层异常文本多为英文（"xxx not found"），只记日志、不直接透传。
        logger.warning("批量分配资源时未找到目标: kb=%s", req.knowledge_base_id)
        raise HTTPException(status_code=404, detail="知识库或知识条目不存在") from None
    previous_kb_ids = result.get("previous_kb_ids") or {}
    changed_ids = [aid for aid in result["assigned"] if aid in previous_kb_ids]
    await _invalidate_after_kb_change(changed_ids, req.knowledge_base_id, user_id)
    await log_audit(
        "update",
        "knowledge_item",
        f"batch:{req.knowledge_base_id}",
        f"批量分配 {len(result['assigned'])} 个知识条目",
    )
    return {
        "assignedCount": len(result["assigned"]),
        "skippedCount": len(result["skipped"]),
        "skippedIds": result["skipped"],
    }
