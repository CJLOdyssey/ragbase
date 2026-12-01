"""查询改写 API —— 使用策略模式实现的可扩展查询改写。"""

from typing import Any, Literal

from auth import get_user_id
from core.infra.logging_config import get_logger
from fastapi import APIRouter, Request
from pydantic import BaseModel, Field, field_validator
from pydantic.alias_generators import to_camel

from routers.query_strategies import QueryRewriteEngine, rewrite_query

logger = get_logger(__name__)
router = APIRouter(tags=["query"])


class HistoryMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=10000)


class QueryRewriteIn(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    query: str = Field(min_length=1, max_length=10000)
    history: list[HistoryMessage] | None = Field(default=None, max_length=50)
    session_id: str | None = None

    @field_validator("query")
    @classmethod
    def _strip_query(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("查询内容不能为空")
        return stripped


class QueryRewriteOut(BaseModel):
    model_config = {"alias_generator": to_camel, "populate_by_name": True}
    rewritten_query: str
    original_query: str


@router.post("/api/query/rewrite", response_model=QueryRewriteOut)
async def rewrite_query_endpoint(req: QueryRewriteIn, request: Request) -> Any:
    """利用对话历史作为上下文改写查询。

    使用策略模式应用多条改写规则：
    - PronounResolutionStrategy：根据历史上下文解析代词
    - ContextExpansionStrategy：用上下文关键词扩展短查询

    新增策略无需修改本端点（OCP 开闭原则）。
    """
    user_id = get_user_id(request)
    original = req.query.strip()

    if not original:
        return QueryRewriteOut(rewritten_query=original, original_query=original)

    history = req.history or []
    rewritten = rewrite_query(original, history)

    logger.info(
        "Query rewrite | user=%s | session=%s | original=%s | rewritten=%s",
        user_id, req.session_id, original, rewritten,
    )

    return QueryRewriteOut(rewritten_query=rewritten, original_query=original)


@router.get("/api/query/strategies")
async def list_strategies() -> dict[str, Any]:
    """列出可用的改写策略，便于调试/检查。"""
    engine = QueryRewriteEngine()
    return {
        "strategies": [
            {
                "name": strategy.__class__.__name__,
                "description": strategy.__class__.__doc__.strip().split("\n")[0] if strategy.__class__.__doc__ else "",
            }
            for strategy in engine.strategies
        ]
    }
