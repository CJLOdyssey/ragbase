"""API key CRUD——加密、存储、列出、更新、删除用户的 API key。

用法::

    from repository.keys_crud import create_api_key, get_api_keys

    key = await create_api_key(user_id, "deepseek", plaintext_key="sk-...")
    keys = await get_api_keys(user_id)  # key_masked only, never plaintext
"""

import os
from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

from core.infra.database import UserApiKey, get_session_factory
from core.infra.key_vault import decrypt_api_key, encrypt_api_key, mask_api_key, try_decrypt_api_key
from core.infra.logging_config import get_logger
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

logger = get_logger(__name__)


def _parse_models(raw: str | None) -> list[str]:
    """将以逗号连接的 models 列拆分为非空列表。"""
    return [m.strip() for m in raw.split(",") if m.strip()] if raw else []


def _can_access(row: UserApiKey, user_id: str) -> bool:
    """仅当调用方拥有该密钥时返回 True。"""
    return row.user_id == user_id


def _shared_demo_enabled() -> bool:
    return os.environ.get("ENABLE_SHARED_DEMO_KEYS", "").strip().lower() in (
        "1",
        "true",
        "yes",
    )


def mask_api_key_status(ciphertext: str) -> tuple[str, bool]:
    """返回展示用掩码，以及存储的密钥是否无法解密。"""
    plaintext = try_decrypt_api_key(ciphertext)
    if plaintext is None:
        return "**** (解密失败，请重新录入)", True
    return mask_api_key(plaintext), False


async def _clear_other_defaults(
    session: AsyncSession, user_id: str, exclude_id: str | None = None
) -> None:
    """在设置新默认密钥前，降级该用户的所有其他默认密钥。"""
    stmt = select(UserApiKey).where(
        UserApiKey.user_id == user_id,
        UserApiKey.is_default.is_(True),
    )
    if exclude_id is not None:
        stmt = stmt.where(UserApiKey.id != exclude_id)
    for other in (await session.execute(stmt)).scalars().all():
        other.is_default = False


async def create_api_key(
    user_id: str,
    provider: str,
    capabilities: list[str] | None = None,
    label: str = "",
    plaintext_key: str = "",
    base_url: str | None = None,
    models: list[str] | None = None,
    model_types: dict[str, str] | None = None,
    is_default: bool = False,
) -> UserApiKey:
    """保存新的 API key——存储前加密，返回创建的密钥。"""
    factory = get_session_factory()
    async with factory() as session:
        # If set as default, clear other defaults for this user
        if is_default:
            await _clear_other_defaults(session, user_id)

        encrypted = encrypt_api_key(plaintext_key)
        obj = UserApiKey(
            id=str(uuid4()),
            user_id=user_id,
            provider=provider,
            capabilities=capabilities if capabilities is not None else ["llm"],
            label=label,
            encrypted_key=encrypted,
            base_url=base_url,
            models=",".join(models) if models else "",
            model_types=model_types,
            is_active=True,
            is_default=is_default,
        )
        session.add(obj)
        await session.commit()
        await session.refresh(obj)
        return obj


async def get_api_keys(user_id: str) -> list[dict[str, Any]]:
    """列出用户的 API 密钥——只返回掩码，绝不返回原文。

    当前用户没有密钥时回退到 anonymous 用户的密钥，便于新浏览器直接使用预配置密钥。
    """
    factory = get_session_factory()
    async with factory() as session:
        stmt = (
            select(UserApiKey)
            .where(UserApiKey.user_id == user_id)
            .order_by(UserApiKey.created_at)
        )
        result = await session.execute(stmt)
        rows: list[UserApiKey] = list(result.scalars().all())

        # 最终回退：显式开启共享演示时读取 anonymous 用户的预配置密钥。
        if not rows and user_id != "anonymous" and _shared_demo_enabled():
            stmt = (
                select(UserApiKey)
                .where(UserApiKey.user_id == "anonymous")
                .order_by(UserApiKey.created_at)
            )
            result = await session.execute(stmt)
            rows = list(result.scalars().all())

        results = []
        failed_ids: list[str] = []
        for r in rows:
            key_masked, decryption_error = mask_api_key_status(r.encrypted_key)
            if decryption_error:
                failed_ids.append(r.id)
            results.append(
                {
                    "id": r.id,
                    "provider": r.provider,
                    "capabilities": list(r.capabilities or []),
                    "model_types": r.model_types,
                    "label": r.label,
                    "key_masked": key_masked,
                    "base_url": r.base_url,
                    "models": _parse_models(r.models),
                    "is_active": r.is_active,
                    "is_default": r.is_default,
                    "status": "decrypt_failed" if decryption_error else "ok",
                    "decryption_error": decryption_error,
                    "last_used_at": r.last_used_at.isoformat() if r.last_used_at else None,
                    "created_at": r.created_at.isoformat() if r.created_at else None,
                }
            )

        # 逐条告警会把列表接口的日志刷满，这里按用户汇总一条。
        if failed_ids:
            logger.warning(
                "API key decryption failed | user=%s | count=%d | keys=%s",
                user_id,
                len(failed_ids),
                ",".join(failed_ids),
            )
        return results


async def get_api_key_for_use(key_id: str, user_id: str) -> dict[str, Any] | None:
    """获取解密后的 API key 以供实际使用（非掩码）。

    Args:
        key_id: 要获取密钥的 UUID。
        user_id: 所属用户 ID。

    Returns:
        包含 provider、api_key（明文）、base_url 和 models 的字典；
        密钥未找到或已停用时返回 None。

    """
    factory = get_session_factory()
    async with factory() as session:
        stmt = select(UserApiKey).where(
            UserApiKey.id == key_id,
            UserApiKey.user_id == user_id,
            UserApiKey.is_active.is_(True),
        )
        result = await session.execute(stmt)
        row = result.scalar_one_or_none()

        if row is None and user_id != "anonymous" and _shared_demo_enabled():
            stmt = select(UserApiKey).where(
                UserApiKey.id == key_id,
                UserApiKey.user_id == "anonymous",
                UserApiKey.is_active.is_(True),
            )
            result = await session.execute(stmt)
            row = result.scalar_one_or_none()

        if not row:
            return None

        api_key = try_decrypt_api_key(row.encrypted_key)
        if api_key is None:
            logger.warning(
                "API key decryption failed | key=%s | user=%s", row.id, row.user_id
            )
            return None

        row.last_used_at = datetime.now(UTC)
        await session.commit()

        return {
            "id": row.id,
            "provider": row.provider,
            "capabilities": list(row.capabilities or []),
            "model_types": row.model_types,
            "api_key": api_key,
            "base_url": row.base_url,
            "models": _parse_models(row.models),
        }


async def update_api_key(
    key_id: str,
    user_id: str,
    label: str | None = None,
    plaintext_key: str | None = None,
    base_url: str | None = None,
    models: list[str] | None = None,
    is_active: bool | None = None,
    is_default: bool | None = None,
    capabilities: list[str] | None = None,
    model_types: dict[str, str] | None = None,
) -> dict[str, Any] | None:
    """更新 API key 配置。"""
    factory = get_session_factory()
    async with factory() as session:
        row = await session.get(UserApiKey, key_id)
        if row is None:
            return None
        if not _can_access(row, user_id):
            return None

        if label is not None:
            row.label = label
        if plaintext_key is not None:
            row.encrypted_key = encrypt_api_key(plaintext_key)
        if base_url is not None:
            row.base_url = base_url
        if models is not None:
            row.models = ",".join(models)
        if capabilities is not None:
            row.capabilities = capabilities
        if model_types is not None:
            row.model_types = model_types
        if is_active is not None:
            row.is_active = is_active
        if is_default is not None:
            row.is_default = is_default
            if is_default:
                # Demote any other default of this user (one default per user).
                await _clear_other_defaults(session, user_id, exclude_id=key_id)

        row.updated_at = datetime.now(UTC)
        await session.commit()

        return {
            "id": row.id,
            "label": row.label,
            "provider": row.provider,
            "capabilities": list(row.capabilities or []),
            "model_types": row.model_types,
            "key_masked": mask_api_key(decrypt_api_key(row.encrypted_key)),
            "is_active": row.is_active,
            "is_default": row.is_default,
        }


async def delete_api_key(key_id: str, user_id: str) -> bool:
    """删除 API key。未找到或不归用户所有时返回 False。"""
    factory = get_session_factory()
    async with factory() as session:
        row = await session.get(UserApiKey, key_id)
        if row is None:
            return False
        if not _can_access(row, user_id):
            return False
        await session.delete(row)
        await session.commit()
        return True
