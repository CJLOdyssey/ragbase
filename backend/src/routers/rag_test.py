"""RAG 检索测试工作台 —— 验证数据入库前/后的检索质量。"""

from typing import Any, Literal

from auth import get_user_id, require_role
from core.infra.logging_config import get_logger
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from pydantic.alias_generators import to_camel
from rag.rag_pipeline import retrieve_sources
from repository.assets import list_asset_ids_by_kb

from routers.query_strategies import rewrite_query

logger = get_logger(__name__)
router = APIRouter(tags=["rag"])


class RetrievalTestIn(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    query: str
    top_k: int = Field(default=5, ge=1, le=20)
    rerank: bool = False
    rewrite: bool = False
    knowledge_base_id: str | None = None
    retrieval_method: Literal["hybrid", "semantic", "lexical"] = "hybrid"
    tags: list[str] | None = None


class RetrievalSourceOut(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    asset_id: str | None
    asset_name: str | None
    text: str
    similarity: float


class RetrievalTestOut(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    original_query: str
    query: str
    hit_count: int
    embedding_configured: bool
    sources: list[RetrievalSourceOut]


@router.post("/api/rag/test-retrieval", response_model=RetrievalTestOut)
async def test_retrieval(
    req: RetrievalTestIn,
    request: Request,
    _audit: Any = Depends(require_role("admin", "auditor")),
) -> Any:
    """对单个查询进行试运行检索，返回命中的分块 + 得分。

    复用生产环境的 retrieve_sources 流水线，使工作台测得的
    是真实的搜索质量。支持可选的查询改写以及
    知识库范围限定。
    """
    user_id = get_user_id(request)
    original = req.query.strip()
    if not original:
        raise HTTPException(status_code=400, detail="缺少查询内容")

    # 每请求解析一次该用户自己的嵌入配置；只在本次请求内使用，不写进程级
    # 全局。工作台与生产聊天走同一条检索链路，共享全局会让并发请求互相
    # 覆盖彼此的 key/model（B3）。
    from rag.rag_pipeline import resolve_embedding_provider

    provider = await resolve_embedding_provider(user_id)
    if provider is None:
        logger.warning(
            "No embedding config for user %s — retrieval will be lexical-only",
            user_id,
        )

    effective = original
    if req.rewrite:
        effective = rewrite_query(original, []) or original

    asset_ids = None
    if req.knowledge_base_id:
        asset_ids = await list_asset_ids_by_kb(req.knowledge_base_id, user_id)

    sources = await retrieve_sources(
        query=effective,
        user_id=user_id,
        asset_ids=asset_ids,
        top_k=req.top_k,
        rerank=req.rerank,
        tags=[t.strip().lower() for t in req.tags or [] if t.strip()],
        retrieval_method=req.retrieval_method,
        provider=provider,
    )

    logger.info(
        "RAG test-retrieval | user=%s | kb=%s | query=%s | hits=%d",
        user_id, req.knowledge_base_id, effective, len(sources),
    )

    return RetrievalTestOut(
        original_query=original,
        query=effective,
        hit_count=len(sources),
        embedding_configured=provider is not None,
        sources=[RetrievalSourceOut(**s) for s in sources],
    )
