"""API key 解析——在用户密钥与匿名密钥间查询模型/配置。

用法::

    from repository.keys_resolve import get_api_key_for_model, get_embedding_config

    cfg = await get_api_key_for_model("deepseek-v4-flash", user_id)  # decrypted for use
    emb = await get_embedding_config(preferred_model="bge-m3")
"""

import os
from datetime import UTC, datetime
from typing import Any

from core.infra.database import UserApiKey, get_session_factory
from core.infra.key_vault import decrypt_api_key, try_decrypt_api_key
from core.infra.logging_config import get_logger
from sqlalchemy import ColumnElement, exists, func, select
from sqlalchemy.ext.asyncio import AsyncSession

logger = get_logger(__name__)


def _shared_demo_enabled() -> bool:
    return os.environ.get("ENABLE_SHARED_DEMO_KEYS", "").strip().lower() in (
        "1",
        "true",
        "yes",
    )


def _split_models(raw: str | None) -> list[str]:
    """将以逗号连接的 models 列拆分为非空列表。"""
    return [m.strip() for m in raw.split(",") if m.strip()] if raw else []


async def _resolve_key_row(session: AsyncSession, user_id: str) -> UserApiKey | None:
    stmt = select(UserApiKey).where(
        UserApiKey.user_id == user_id,
        UserApiKey.is_active.is_(True),
        UserApiKey.is_default.is_(True),
    )
    result = await session.execute(stmt)
    row = result.scalar_one_or_none()
    if row and try_decrypt_api_key(row.encrypted_key) is not None:
        return row

    stmt = (
        select(UserApiKey)
        .where(
            UserApiKey.user_id == user_id,
            UserApiKey.is_active.is_(True),
        )
        .order_by(UserApiKey.created_at)
    )
    for candidate in (await session.execute(stmt)).scalars().all():
        if try_decrypt_api_key(candidate.encrypted_key) is not None:
            return candidate
    return None


async def _match_model_in_session(
    session: AsyncSession, user_id: str, model: str
) -> UserApiKey | None:
    stmt = (
        select(UserApiKey)
        .where(
            UserApiKey.user_id == user_id,
            UserApiKey.is_active.is_(True),
            func.concat(",", UserApiKey.models, ",").like(f"%,{model},%"),
        )
        .order_by(UserApiKey.created_at)
        .limit(1)
    )
    result = await session.execute(stmt)
    return result.scalar_one_or_none()


async def get_api_key_for_model(model: str, user_id: str) -> dict[str, Any] | None:
    """获取逗号分隔的 models 列表中包含 ``model`` 的有效密钥。

    优先使用用户自己的密钥，回退到 ``anonymous`` 密钥。模型按条目精确匹配——
    拒绝子串匹配，确保 ``deepseek-v4-flash`` 的密钥永远不会服务
    ``deepseek-v4-flash-x`` 请求。
    """
    if not model:
        return None

    factory = get_session_factory()
    async with factory() as session:
        row = await _match_model_in_session(session, user_id, model)
        if row is None and user_id != "anonymous":
            row = await _match_model_in_session(session, "anonymous", model)
        if not row:
            return None

        row.last_used_at = datetime.now(UTC)
        await session.commit()
        return {
            "id": row.id,
            "provider": row.provider,
            "capabilities": list(row.capabilities or []),
            "model_types": row.model_types,
            "api_key": decrypt_api_key(row.encrypted_key),
            "base_url": row.base_url,
            "models": _split_models(row.models),
        }


async def get_default_api_key(user_id: str) -> dict[str, Any] | None:
    """获取用户的默认 API key；显式开启共享演示时才回退到 anonymous。"""
    factory = get_session_factory()
    async with factory() as session:
        row = await _resolve_key_row(session, user_id)
        if row is None and user_id != "anonymous" and _shared_demo_enabled():
            row = await _resolve_key_row(session, "anonymous")

        if not row:
            return None

        api_key = try_decrypt_api_key(row.encrypted_key)
        if api_key is None:
            logger.warning(
                "Skipping undecryptable default API key | key=%s | user=%s",
                row.id,
                row.user_id,
            )
            return None

        row.last_used_at = datetime.now(UTC)
        await session.commit()

        return {
            "id": row.id,
            "provider": row.provider,
            "api_key": api_key,
            "base_url": row.base_url,
            "models": _split_models(row.models),
        }


def _pick_embedding_model(models: str) -> str | None:
    """从密钥以逗号连接的 models 列表中挑选一个支持嵌入的模型。

    无论列表顺序如何，优先选择 bge-m3（输出确定性的 1024 维向量），
    而非其他名称含 embedding 的模型。
    """
    candidates = _split_models(models)
    for m in candidates:
        if "bge-m3" in m.lower():
            return m
    for m in candidates:
        lowered = m.lower()
        if "embedding" in lowered or "bge-" in lowered:
            return m
    return None


def _pick_rerank_model(models: str) -> str | None:
    """从密钥以逗号连接的 models 列表中挑选一个重排模型。

    优先选择 bge-reranker-v2-m3，而非其他名称含 rerank 的模型。
    """
    candidates = _split_models(models)
    for m in candidates:
        if "bge-reranker-v2-m3" in m.lower():
            return m
    for m in candidates:
        if "rerank" in m.lower():
            return m
    return None


async def get_rerank_config() -> dict[str, str] | None:
    """解析重排端点：{api_key, base_url, model}。

    优先选择 models 列表中声明了重排模型的有效密钥；没有任何密钥声明时
    返回 None（重排保持禁用）。
    """
    factory = get_session_factory()
    async with factory() as session:
        stmt = (
            select(UserApiKey)
            .where(UserApiKey.is_active.is_(True))
            .order_by(UserApiKey.created_at)
        )
        rows = (await session.execute(stmt)).scalars().all()

    for row in rows:
        model = _pick_rerank_model(row.models)
        if model and row.base_url:
            return {
                "api_key": decrypt_api_key(row.encrypted_key),
                "base_url": row.base_url,
                "model": model,
            }
    return None


async def get_embedding_config(
    preferred_model: str | None = None,
) -> dict[str, str | None] | None:
    """解析嵌入端点：{api_key, base_url, model}。

    当提供 ``preferred_model``（KB 绑定的嵌入模型）时，精确声明该模型的有效
    嵌入能力密钥胜出——使查询/文档向量保持在 KB 自身的空间中。否则回退到
    全局启发式：models 列表中含嵌入模型名称（如 bge-m3 / *-embedding-*）的
    有效嵌入能力密钥；再否则为使用旧版 DashScope 端点的最早嵌入能力密钥。
    """
    async def _embedding_key_rows() -> list[UserApiKey]:
        """有效的嵌入能力密钥，最早创建的在前。"""
        factory = get_session_factory()
        async with factory() as session:
            stmt = (
                select(UserApiKey)
                .where(
                    UserApiKey.is_active.is_(True),
                    _capabilities_contains(session, "embedding"),
                )
                .order_by(UserApiKey.created_at)
            )
            rows = (await session.execute(stmt)).scalars().all()
        return list(rows)

    if preferred_model:
        for row in await _embedding_key_rows():
            declared = _split_models(row.models)
            if preferred_model in declared:
                entry = _entry_from_row(row)
                if entry is None:
                    continue
                return {
                    "api_key": entry["api_key"],
                    "base_url": row.base_url,
                    "model": preferred_model,
                }
        logger.warning(
            "Preferred embedding model %r not declared on any active "
            "embedding-capability key — falling back to global resolution",
            preferred_model,
        )

    rows = await _embedding_key_rows()
    if not rows:
        return None
    for row in rows:
        model = _pick_embedding_model(row.models)
        if model:
            return {
                "api_key": decrypt_api_key(row.encrypted_key),
                "base_url": row.base_url,
                "model": model,
            }
    row = rows[0]
    # Imported lazily: keys_crud sits at the tail of rag -> core -> repository
    # import chain; a top-level import would cycle back into rag_embedding.
    from rag.rag_embedding import EMBEDDING_MODEL

    return {
        "api_key": decrypt_api_key(row.encrypted_key),
        # Keep the key's own endpoint: a key without declared embedding models
        # may still point at an OpenAI-compatible provider (e.g. SiliconFlow).
        # Only a key with no base_url at all falls back to the legacy DashScope
        # native protocol. Model comes from EMBEDDING_MODEL (env-tunable), never
        # hardcoded.
        "base_url": row.base_url,
        "model": EMBEDDING_MODEL,
    }


async def get_embedding_api_key() -> str | None:
    """获取用于嵌入的解密后 API key（向后兼容垫片）。"""
    cfg = await get_embedding_config()
    return cfg["api_key"] if cfg else None


async def get_tool_api_key(provider: str) -> str | None:
    """获取某工具提供方（如 'tavily'）的解密后 API key。"""
    factory = get_session_factory()
    async with factory() as session:
        stmt = (
            select(UserApiKey)
            .where(
                UserApiKey.provider == provider,
                UserApiKey.is_active.is_(True),
                _capabilities_contains(session, "tool"),
            )
            .order_by(UserApiKey.created_at)
            .limit(1)
        )
        row = (await session.execute(stmt)).scalar_one_or_none()
        if row is None:
            return None
        return decrypt_api_key(row.encrypted_key)


def _capabilities_contains(session: AsyncSession, capability: str) -> ColumnElement[bool]:
    """数组包含判断：postgres 上用 JSONB ``@>``，sqlite 上用 ``json_each``。

    ``UserApiKey.capabilities`` 在 postgres 上是 JSONB（``contains`` 编译为
    ``@>`` 运算符），但在 sqlite 上是普通 JSON（``with_variant``），后者不存在
    ``@>`` 运算符——用 json1 的 ``json_each`` 表函数模拟“数组包含值”，
    使两种引擎都在 SQL 层完成过滤。
    """
    if session.get_bind().dialect.name == "postgresql":
        return UserApiKey.capabilities.contains([capability])
    elements = func.json_each(UserApiKey.capabilities).table_valued("value")
    return exists(select(elements.c.value).where(elements.c.value == capability))
