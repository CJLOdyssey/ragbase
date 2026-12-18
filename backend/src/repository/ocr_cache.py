"""PDF 页级 OCR 结果缓存仓储（按用户作用域哈希 + 页码 + 模型）。"""

from __future__ import annotations

from collections.abc import Iterable
from datetime import UTC, datetime
from typing import Any, cast
from uuid import uuid4

from core.infra.database import get_session_factory
from orm.infra import OcrPageCacheDB
from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert


async def get_ocr_page_texts(
    file_hash: str, model: str, page_indexes: Iterable[int]
) -> dict[int, str]:
    """读取指定页的缓存文本；未命中的页不出现在返回字典里。"""
    indexes = list(page_indexes)
    if not indexes:
        return {}
    factory = get_session_factory()
    async with factory() as session:
        rows = (
            await session.execute(
                select(OcrPageCacheDB).where(
                    OcrPageCacheDB.file_hash == file_hash,
                    OcrPageCacheDB.model == model,
                    OcrPageCacheDB.page_index.in_(indexes),
                )
            )
        ).scalars().all()
    return {row.page_index: row.text for row in rows}


async def save_ocr_page_texts(
    file_hash: str, model: str, texts: dict[int, str]
) -> None:
    """写入/更新页级 OCR 缓存（幂等 upsert，避免并发任务撞唯一约束丢缓存）。"""
    if not texts:
        return
    now = datetime.now(UTC)
    rows = [
        {
            "id": str(uuid4()),
            "file_hash": file_hash,
            "page_index": page_index,
            "model": model,
            "text": text,
            "created_at": now,
        }
        for page_index, text in texts.items()
    ]
    factory = get_session_factory()
    async with factory() as session:
        dialect = session.get_bind().dialect.name
        if dialect in {"postgresql", "sqlite"}:
            stmt = (
                pg_insert(OcrPageCacheDB).values(rows)
                if dialect == "postgresql"
                else sqlite_insert(OcrPageCacheDB).values(rows)
            )
            stmt = stmt.on_conflict_do_update(
                index_elements=["file_hash", "page_index", "model"],
                set_={"text": stmt.excluded.text},
            )
            await session.execute(stmt)
            await session.commit()
            return
        # 其他方言退化为逐条更新/插入
        for page_index, text in texts.items():
            result = await session.execute(
                update(OcrPageCacheDB)
                .where(
                    OcrPageCacheDB.file_hash == file_hash,
                    OcrPageCacheDB.model == model,
                    OcrPageCacheDB.page_index == page_index,
                )
                .values(text=text)
            )
            if cast(Any, result).rowcount == 0:
                session.add(
                    OcrPageCacheDB(
                        file_hash=file_hash,
                        page_index=page_index,
                        model=model,
                        text=text,
                    )
                )
        await session.commit()
