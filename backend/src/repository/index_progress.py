"""索引进度跟踪——基于 Redis 的资源索引进度存储。

用法::

    from repository.index_progress import set_index_progress, get_index_progress

    await set_index_progress(knowledge_item_id, "embedding", 60, "Embedding chunks...")
    progress = await get_index_progress(knowledge_item_id)  # 结构为 {stage, percentage, message}
"""

import json
import os
from typing import Any

from broker import get_redis
from core.infra.logging_config import get_logger

logger = get_logger(__name__)

PROGRESS_KEY_PREFIX = "index_progress:"
PROGRESS_TTL_SECONDS = 600  # 10 分钟；任务运行期间由心跳续期
INDEX_LOCK_TTL_SECONDS = 600
INDEX_LOCK_RENEW_INTERVAL_SECONDS = max(
    5, int(os.environ.get("INDEX_LOCK_RENEW_INTERVAL_SECONDS", "60"))
)


def _lock_key(knowledge_item_id: str) -> str:
    return f"index_lock:{knowledge_item_id}"


async def acquire_index_lock(
    knowledge_item_id: str, *, token: str | None = None
) -> bool:
    """原子抢占索引锁；Redis 不可用时降级放行（避免存储故障阻断任务）。"""
    try:
        r = get_redis()
        acquired = await r.set(
            _lock_key(knowledge_item_id),
            token or "1",
            ex=INDEX_LOCK_TTL_SECONDS,
            nx=True,
        )
        return bool(acquired)
    except Exception:
        logger.debug("acquire_index_lock failed for %s", knowledge_item_id, exc_info=True)
        return True


async def refresh_index_lock(
    knowledge_item_id: str, *, token: str | None = None
) -> bool:
    """任务心跳：续期索引锁，避免长耗时索引中途失锁导致并发重入。

    传入 token 时只续期自己持有的锁，锁已被接管时不替他人续租。
    """
    try:
        r = get_redis()
        if token is not None:
            current = await r.get(_lock_key(knowledge_item_id))
            if isinstance(current, bytes):
                current = current.decode()
            if current != token:
                return False
        return bool(await r.expire(_lock_key(knowledge_item_id), INDEX_LOCK_TTL_SECONDS))
    except Exception:
        logger.debug("refresh_index_lock failed for %s", knowledge_item_id, exc_info=True)
        return False


async def touch_index_progress(knowledge_item_id: str) -> bool:
    """任务心跳：续期进度 key，避免长任务进行中进度过期导致前端卡死。"""
    try:
        r = get_redis()
        return bool(
            await r.expire(
                f"{PROGRESS_KEY_PREFIX}{knowledge_item_id}", PROGRESS_TTL_SECONDS
            )
        )
    except Exception:
        logger.debug("touch_index_progress failed for %s", knowledge_item_id, exc_info=True)
        return False


async def release_index_lock(knowledge_item_id: str, *, token: str | None = None) -> None:
    """释放索引锁；传入 token 时仅删除自己持有的锁，避免误删他人租约。"""
    try:
        r = get_redis()
        if token is not None:
            current = await r.get(_lock_key(knowledge_item_id))
            if isinstance(current, bytes):
                current = current.decode()
            # 锁已被他人接管或已过期时不得删除：否则会误删新持有者的租约。
            if current != token:
                return
        await r.delete(_lock_key(knowledge_item_id))
    except Exception:
        logger.debug("release_index_lock failed for %s", knowledge_item_id, exc_info=True)


async def set_index_progress(
    knowledge_item_id: str, stage: str, percentage: int, message: str
) -> None:
    """将索引进度存入 Redis，TTL 为 10 分钟。

    Args:
        knowledge_item_id: 正在被索引的资源。
        stage: parsing、chunking、embedding、storing、done、failed 之一。
        percentage: 0-100 的进度百分比。
        message: 人类可读的状态消息。
    """
    try:
        r = get_redis()
        key = f"{PROGRESS_KEY_PREFIX}{knowledge_item_id}"
        value = json.dumps(
            {"stage": stage, "percentage": percentage, "message": message},
            ensure_ascii=False,
        )
        await r.set(key, value, ex=PROGRESS_TTL_SECONDS)
    except Exception:
        logger.debug("set_index_progress failed for %s", knowledge_item_id, exc_info=True)


async def get_index_progress(knowledge_item_id: str) -> dict[str, Any] | None:
    """从 Redis 读取索引进度。

    Returns:
        包含 stage、percentage、message 的字典；无进度数据时返回 None。
    """
    try:
        r = get_redis()
        key = f"{PROGRESS_KEY_PREFIX}{knowledge_item_id}"
        raw = await r.get(key)
        if raw is None:
            return None
        data = json.loads(raw)
        return data if isinstance(data, dict) else None
    except Exception:
        logger.debug("get_index_progress failed for %s", knowledge_item_id, exc_info=True)
        return None


async def get_index_progress_batch(
    knowledge_item_ids: list[str],
) -> dict[str, dict[str, Any]]:
    """一次读取多个知识条目的进度，返回有数据的编号到进度映射。"""
    if not knowledge_item_ids:
        return {}
    try:
        r = get_redis()
        keys = [f"{PROGRESS_KEY_PREFIX}{knowledge_item_id}" for knowledge_item_id in knowledge_item_ids]
        values = await r.mget(keys)
        result: dict[str, dict[str, Any]] = {}
        for knowledge_item_id, raw in zip(knowledge_item_ids, values or [], strict=False):
            if raw is None:
                continue
            data = json.loads(raw)
            if isinstance(data, dict):
                result[knowledge_item_id] = data
        return result
    except Exception:
        logger.debug("get_index_progress_batch failed", exc_info=True)
        return {}
