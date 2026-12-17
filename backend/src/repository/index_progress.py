"""索引进度跟踪——基于 Redis 的资源索引进度存储。

用法::

    from repository.index_progress import set_index_progress, get_index_progress

    await set_index_progress(knowledge_item_id, "embedding", 60, "Embedding chunks...")
    progress = await get_index_progress(knowledge_item_id)  # 结构为 {stage, percentage, message}
"""

import json
from typing import Any

from broker import get_redis
from core.infra.logging_config import get_logger

logger = get_logger(__name__)

PROGRESS_KEY_PREFIX = "index_progress:"
PROGRESS_TTL_SECONDS = 600  # 10 分钟
INDEX_LOCK_TTL_SECONDS = 600


def _lock_key(knowledge_item_id: str) -> str:
    return f"index_lock:{knowledge_item_id}"


async def acquire_index_lock(knowledge_item_id: str) -> bool:
    """原子抢占索引锁；Redis 不可用时降级放行（避免存储故障阻断任务）。"""
    try:
        r = get_redis()
        acquired = await r.set(
            _lock_key(knowledge_item_id), "1", ex=INDEX_LOCK_TTL_SECONDS, nx=True
        )
        return bool(acquired)
    except Exception:
        logger.debug("acquire_index_lock failed for %s", knowledge_item_id, exc_info=True)
        return True


async def release_index_lock(knowledge_item_id: str) -> None:
    try:
        r = get_redis()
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
