"""启动期向量维度自检：EMBEDDING_DIM、数据库列宽、模型原生维度必须自洽。

为什么要自检：pgvector 的列宽是定长的，配置与列宽不一致时只会在入库那一刻
由数据库抛出 ``expected N dimensions, not M``，被全局异常处理器包成 500。
把校验提前到进程启动，可以让「迁移没跑」「模型维度小于目标维度」这类配置
错误在服务起不来的阶段就暴露，而不是在用户上传文档时才失败。

检查项（``EMBEDDING_DIM_CHECK=0`` 可整体关闭，便于离线开发/CI）：
1. vector_chunks.embedding 的实际维度 vs EMBEDDING_DIM —— 不一致拒绝启动；
2. 模型原生输出维度 vs EMBEDDING_DIM —— 小于目标维度拒绝启动（无法补齐语义），
   大于目标维度仅告警（本地截断 + L2 归一化）；
3. EMBEDDING_DIM 超过 halfvec 索引上限（4000）时告警：检索将退化为顺序扫描。

模型探测依赖全局嵌入配置（EMBEDDING_MODEL + EMBEDDING_API_KEY/OPENAI_API_KEY）；
项目默认 BYOK（密钥存在库里、按用户解析），此时跳过模型探测并记录原因，
模型维度由首次索引时的 ``_fit_dimension`` 兜底校验。
"""

import asyncio
import os
from typing import Any

from core.infra.logging_config import get_logger

from rag.rag_embedding import EMBEDDING_DIM, EmbeddingProvider
from rag.rag_vector_type import MAX_INDEX_DIM, PG_TYPE

logger = get_logger(__name__)

CHECK_ENABLED = os.environ.get("EMBEDDING_DIM_CHECK", "1").strip().lower() not in {
    "0",
    "false",
    "no",
}


def check_consistency(
    target: int, native: int | None, column: int | None
) -> tuple[list[str], list[str]]:
    """返回 (致命问题, 告警)。空的问题列表表示配置自洽。"""
    problems: list[str] = []
    warnings: list[str] = []

    if column is not None and column != target:
        problems.append(
            f"vector_chunks.embedding 实际是 {column} 维，而 EMBEDDING_DIM={target}；"
            "请执行 alembic upgrade head 对齐表结构，或把 EMBEDDING_DIM 改回列宽"
        )
    if native is not None:
        if native < target:
            problems.append(
                f"嵌入模型原生输出 {native} 维，小于 EMBEDDING_DIM={target} 维，"
                "短维无法补齐语义；请调低 EMBEDDING_DIM 或更换模型后重建向量"
            )
        elif native > target:
            warnings.append(
                f"嵌入模型原生输出 {native} 维，将截断到 {target} 维并做 L2 归一化"
            )
    if target > MAX_INDEX_DIM:
        warnings.append(
            f"EMBEDDING_DIM={target} 超过 {PG_TYPE} 的 HNSW 索引上限 {MAX_INDEX_DIM}，"
            "向量检索将退化为顺序扫描"
        )
    return problems, warnings


async def _column_dim() -> int | None:
    """读取 vector_chunks.embedding 的 typmod（pgvector 直接以维度作 typmod）。"""
    from core.infra.database import get_session_factory
    from sqlalchemy import text

    factory = get_session_factory()
    async with factory() as session:
        typmod = (
            await session.execute(
                text(
                    "SELECT atttypmod FROM pg_attribute "
                    "WHERE attrelid = to_regclass('vector_chunks') "
                    "AND attname = 'embedding'"
                )
            )
        ).scalar()
    return int(typmod) if typmod and int(typmod) > 0 else None


def _env_provider() -> Any:
    """按环境变量构造探测用 provider；未配置全局密钥时返回 None。"""
    api_key = os.environ.get("EMBEDDING_API_KEY") or os.environ.get("OPENAI_API_KEY", "")
    model = os.environ.get("EMBEDDING_MODEL", "")
    if not api_key or not model:
        return None
    return EmbeddingProvider(
        api_key=api_key,
        model=model,
        base_url=os.environ.get("EMBEDDING_BASE_URL") or os.environ.get("OPENAI_BASE_URL"),
    )


async def verify_embedding_dimensions() -> None:
    """启动期自检入口；发现致命不一致时抛 RuntimeError 拒绝启动。"""
    if not CHECK_ENABLED:
        logger.info("[DIM CHECK] disabled via EMBEDDING_DIM_CHECK=0, skipped")
        return

    column: int | None = None
    try:
        column = await _column_dim()
    except Exception as exc:  # noqa: BLE001 — 数据库不可用已由 init_db 告警，这里不重复失败
        logger.warning("[DIM CHECK] column dim unavailable, skipped: %s", exc)

    native: int | None = None
    provider = _env_provider()
    if provider is None:
        logger.info(
            "[DIM CHECK] model probe skipped (no global embedding key; BYOK resolves per user)"
        )
    else:
        try:
            native = await asyncio.to_thread(provider.probe_native_dim)
        except Exception as exc:  # noqa: BLE001 — 外呼失败不应阻断启动
            logger.warning("[DIM CHECK] model probe failed, skipped: %s", exc)

    problems, warnings = check_consistency(EMBEDDING_DIM, native, column)
    for item in warnings:
        logger.warning("[DIM CHECK] %s", item)
    if problems:
        detail = "; ".join(problems)
        logger.error("[DIM CHECK] failed: %s", detail)
        raise RuntimeError(f"embedding dimension check failed: {detail}")
    logger.info(
        "[DIM CHECK] ok | target=%d | model=%s | column=%s",
        EMBEDDING_DIM,
        native if native is not None else "unknown",
        column if column is not None else "unknown",
    )
