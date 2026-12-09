"""API key 解析——在用户密钥与匿名密钥间查询模型/配置。

用法::

    from repository.keys_resolve import get_api_key_for_model, get_embedding_config

    cfg = await get_api_key_for_model("deepseek-v4-flash", user_id)  # 已解密，可直接使用
    emb = await get_embedding_config(preferred_model="bge-m3")
"""

from datetime import UTC, datetime
from typing import Any

from core.infra.database import UserApiKey, get_session_factory
from core.infra.key_vault import decrypt_api_key, try_decrypt_api_key
from core.infra.logging_config import get_logger
from sqlalchemy import ColumnElement, exists, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from repository.keys_policy import is_model_enabled, shared_demo_enabled

logger = get_logger(__name__)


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


async def _match_models_in_session(
    session: AsyncSession, user_id: str, model: str
) -> list[UserApiKey]:
    stmt = (
        select(UserApiKey)
        .where(
            UserApiKey.user_id == user_id,
            UserApiKey.is_active.is_(True),
            func.concat(",", UserApiKey.models, ",").like(f"%,{model},%"),
        )
        .order_by(UserApiKey.created_at)
    )
    result = await session.execute(stmt)
    return list(result.scalars().all())


async def get_api_key_for_model(model: str, user_id: str) -> dict[str, Any] | None:
    """获取逗号分隔的 models 列表中包含 ``model`` 的有效密钥。

    优先使用用户自己的密钥，回退到 ``anonymous`` 密钥。模型按条目精确匹配——
    拒绝子串匹配，确保 ``deepseek-v4-flash`` 的密钥永远不会服务
    ``deepseek-v4-flash-x`` 请求。

    密钥轮换后历史密文可能无法用当前 secret 解密；此时跳过该条继续尝试
    下一条有效密钥，避免一把损坏的历史密钥让整个生成请求 500。
    """
    if not model:
        return None

    factory = get_session_factory()
    async with factory() as session:
        rows = await _match_models_in_session(session, user_id, model)
        if not rows and user_id != "anonymous":
            rows = await _match_models_in_session(session, "anonymous", model)

        for row in rows:
            if not is_model_enabled(row.advanced_config, model):
                logger.info(
                    "Skipping disabled model | key=%s | user=%s | model=%s",
                    row.id,
                    row.user_id,
                    model,
                )
                continue
            api_key = try_decrypt_api_key(row.encrypted_key)
            if api_key is None:
                logger.warning(
                    "Skipping undecryptable API key | key=%s | user=%s | model=%s",
                    row.id,
                    row.user_id,
                    model,
                )
                continue

            row.last_used_at = datetime.now(UTC)
            await session.commit()
            return {
                "id": row.id,
                "provider": row.provider,
                "capabilities": list(row.capabilities or []),
                "model_types": row.model_types,
                "advanced_config": row.advanced_config,
                "api_key": api_key,
                "base_url": row.base_url,
                "models": _split_models(row.models),
            }

        return None


async def get_default_api_key(user_id: str) -> dict[str, Any] | None:
    """获取用户的默认 API key；显式开启共享演示时才回退到 anonymous。"""
    factory = get_session_factory()
    async with factory() as session:
        row = await _resolve_key_row(session, user_id)
        if row is None and user_id != "anonymous" and shared_demo_enabled():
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
            "advanced_config": row.advanced_config,
            "models": _split_models(row.models),
        }


def _pick_embedding_model(
    models: str,
    advanced_config: dict[str, Any] | None = None,
) -> str | None:
    """从密钥以逗号连接的 models 列表中挑选一个支持嵌入的模型。

    无论列表顺序如何，优先选择 bge-m3（输出确定性的 1024 维向量），
    而非其他名称含 embedding 的模型。
    """
    candidates = _split_models(models)
    for m in candidates:
        if is_model_enabled(advanced_config, m) and "bge-m3" in m.lower():
            return m
    for m in candidates:
        if not is_model_enabled(advanced_config, m):
            continue
        lowered = m.lower()
        if "embedding" in lowered or "bge-" in lowered:
            return m
    return None


def _pick_rerank_model(
    models: str,
    advanced_config: dict[str, Any] | None = None,
) -> str | None:
    """从密钥以逗号连接的 models 列表中挑选一个重排模型。

    优先选择 bge-reranker-v2-m3，而非其他名称含 rerank 的模型。
    """
    candidates = _split_models(models)
    for m in candidates:
        if (
            is_model_enabled(advanced_config, m)
            and "bge-reranker-v2-m3" in m.lower()
        ):
            return m
    for m in candidates:
        if not is_model_enabled(advanced_config, m):
            continue
        if "rerank" in m.lower():
            return m
    return None


def _pick_llm_model(
    models: str,
    advanced_config: dict[str, Any] | None = None,
) -> str | None:
    """从密钥声明的模型中挑一个用于对话补全的 LLM 模型。"""
    for model in _split_models(models):
        if not is_model_enabled(advanced_config, model):
            continue
        lowered = model.lower()
        if any(marker in lowered for marker in ("embedding", "rerank", "bge-")):
            continue
        return model
    return None


async def _active_key_rows(user_id: str, capability: str) -> list[UserApiKey]:
    """取某用户具备指定能力的有效密钥，最早创建的在前。

    用户维度必须参与过滤：不带 ``user_id`` 的解析会跨用户取用密钥，
    是不带用户过滤时跨用户取用密钥的根因之一。
    """
    factory = get_session_factory()
    async with factory() as session:
        stmt = (
            select(UserApiKey)
            .where(
                UserApiKey.user_id == user_id,
                UserApiKey.is_active.is_(True),
                _capabilities_contains(session, capability),
            )
            .order_by(UserApiKey.created_at)
        )
        rows = (await session.execute(stmt)).scalars().all()
    return list(rows)


async def _usable_key_rows(user_id: str, capability: str) -> list[UserApiKey]:
    """按用户解析密钥行；仅在显式开启共享演示时回落到 ``anonymous``。

    空 ``user_id`` 一律 fail-closed（返回空列表），绝不落到全局池——
    「不知道请求者是谁」时宁可不解析，也不能借别人的密钥。
    """
    if not user_id or not user_id.strip():
        logger.warning(
            "Refusing to resolve %s key without user_id — failing closed",
            capability,
        )
        return []
    rows = await _active_key_rows(user_id, capability)
    if not rows and user_id != "anonymous" and shared_demo_enabled():
        rows = await _active_key_rows("anonymous", capability)
        if rows:
            logger.info(
                "Shared demo %s key fallback | user=%s", capability, user_id
            )
    return rows


async def get_rerank_config(user_id: str) -> dict[str, str] | None:
    """解析重排端点：{api_key, base_url, model}。

    只使用 ``user_id`` 自己的有效密钥；显式开启共享演示且本人没有可用
    重排密钥时回落到 ``anonymous``。没有任何密钥声明重排模型时返回
    None（重排保持禁用）。
    """
    for row in await _usable_key_rows(user_id, "rerank"):
        model = _pick_rerank_model(row.models, row.advanced_config)
        if model and row.base_url:
            logger.info(
                "rerank config resolved | user=%s | model=%s | key=%s",
                user_id,
                model,
                row.id,
            )
            return {
                "api_key": decrypt_api_key(row.encrypted_key),
                "base_url": row.base_url,
                "model": model,
            }
    return None


async def get_llm_config(user_id: str) -> dict[str, str] | None:
    """解析该用户的 LLM 对话端点：{api_key, base_url, model}。

    只使用 llm 能力的密钥；显式开启共享演示且本人没有可用 llm 密钥时
    回落到 anonymous。没有任何可用密钥时返回 None，由调用方决定降级。
    """
    for row in await _usable_key_rows(user_id, "llm"):
        model = _pick_llm_model(row.models, row.advanced_config)
        api_key = try_decrypt_api_key(row.encrypted_key)
        if api_key is None:
            logger.warning(
                "Skipping undecryptable llm key | key=%s | user=%s",
                row.id,
                row.user_id,
            )
            continue
        if not model:
            continue
        logger.info(
            "llm config resolved | user=%s | model=%s | key=%s",
            user_id,
            model,
            row.id,
        )
        return {"api_key": api_key, "base_url": row.base_url or "", "model": model}
    return None


async def get_embedding_config(
    user_id: str,
    preferred_model: str | None = None,
) -> dict[str, str | None] | None:
    """解析嵌入端点：{api_key, base_url, model}。

    只使用 ``user_id`` 自己的有效嵌入密钥；显式开启共享演示且本人没有可用
    嵌入密钥时回落到 ``anonymous``。当提供 ``preferred_model``（KB 绑定的
    嵌入模型）时，精确声明该模型的有效密钥胜出——使查询/文档向量保持在
    KB 自身的空间中。否则在该用户的密钥里按启发式挑选：models 列表中含嵌入
    模型名称（如 bge-m3 / *-embedding-*）的密钥；再否则为该用户最早创建的
    嵌入能力密钥。
    """
    rows = await _usable_key_rows(user_id, "embedding")

    if preferred_model:
        for row in rows:
            declared = _split_models(row.models)
            if preferred_model in declared:
                if not is_model_enabled(row.advanced_config, preferred_model):
                    logger.info(
                        "Skipping disabled preferred embedding model | key=%s | user=%s | model=%s",
                        row.id,
                        row.user_id,
                        preferred_model,
                    )
                    continue
                # 密文解不开（密钥轮换后的历史密文）时跳过这把 key，
                # 不能让一个坏 key 阻断整次检索。
                api_key = try_decrypt_api_key(row.encrypted_key)
                if api_key is None:
                    logger.warning(
                        "Skipping undecryptable embedding key | key=%s | user=%s",
                        row.id,
                        row.user_id,
                    )
                    continue
                logger.info(
                    "embedding config resolved | user=%s | model=%s | key=%s",
                    user_id,
                    preferred_model,
                    row.id,
                )
                return {
                    "api_key": api_key,
                    "base_url": row.base_url,
                    "model": preferred_model,
                }
        logger.warning(
            "Preferred embedding model %r is disabled or no longer declared for user %s — "
            "refusing cross-space fallback",
            preferred_model,
            user_id,
        )
        # 知识库的向量必须固定在同一嵌入空间：绑定的模型被禁用/删除后，
        # 不能悄悄换成另一把 Key 上的其他模型或全局默认模型，否则查询向量
        # 与库内向量不同空间，检索结果会静默失真。明确返回 None，由调用方
        # 给出可读提示（索引失败 / 检索降级为词法）。
        return None

    if not rows:
        return None
    for row in rows:
        model = _pick_embedding_model(row.models, row.advanced_config)
        if model:
            logger.info(
                "embedding config resolved | user=%s | model=%s | key=%s",
                user_id,
                model,
                row.id,
            )
            return {
                "api_key": decrypt_api_key(row.encrypted_key),
                "base_url": row.base_url,
                "model": model,
            }
    row = rows[0]
    # 延迟导入：keys_crud 位于 rag -> core -> repository 导入链的末端，
    # 放在顶层会反过来再次进入 rag_embedding，形成循环导入。
    from rag.rag_embedding import EMBEDDING_MODEL

    logger.info(
        "embedding config resolved | user=%s | model=%s | key=%s",
        user_id,
        EMBEDDING_MODEL,
        row.id,
    )
    return {
        "api_key": decrypt_api_key(row.encrypted_key),
        # 沿用密钥自身的接入点：即便没有声明嵌入模型，
        # 该密钥也可能指向兼容 OpenAI 的服务（如 SiliconFlow）。
        # 只有完全没有 base_url 的密钥才回退到旧的 DashScope
        # 原生协议。模型取自 EMBEDDING_MODEL（可通过环境变量调整），
        # 绝不写死。
        "base_url": row.base_url,
        "model": EMBEDDING_MODEL,
    }


async def get_embedding_api_key(user_id: str) -> str | None:
    """获取某用户用于嵌入的解密后 API key（向后兼容垫片）。"""
    cfg = await get_embedding_config(user_id)
    return cfg["api_key"] if cfg else None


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
