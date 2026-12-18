"""PDF 页级 OCR 结果缓存仓储（按文件哈希 + 页码 + 模型）。"""

from __future__ import annotations

from collections.abc import Iterable

from core.infra.database import get_session_factory
from orm.infra import OcrPageCacheDB
from sqlalchemy import select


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
    """写入/更新页级 OCR 缓存。"""
    if not texts:
        return
    factory = get_session_factory()
    async with factory() as session:
        existing_rows = (
            await session.execute(
                select(OcrPageCacheDB).where(
                    OcrPageCacheDB.file_hash == file_hash,
                    OcrPageCacheDB.model == model,
                    OcrPageCacheDB.page_index.in_(list(texts.keys())),
                )
            )
        ).scalars().all()
        existing = {row.page_index: row for row in existing_rows}
        for page_index, text in texts.items():
            row = existing.get(page_index)
            if row is not None:
                row.text = text
            else:
                session.add(
                    OcrPageCacheDB(
                        file_hash=file_hash,
                        page_index=page_index,
                        model=model,
                        text=text,
                    )
                )
        await session.commit()
