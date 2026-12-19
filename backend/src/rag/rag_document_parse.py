"""文档解析统一入口：预览与索引共用，保证「预览看到的文本就是入库文本」。

职责：
- 按后缀调用 rag_parsing.extract_text 做本地解析；
- PDF 扫描件 / 乱码 / 显式开启「PDF 增强解析」时走 rag_ocr.ocr_pdf；
- 开启 image_index 时识别 DOCX/PPTX/XLSX 内嵌图片文字并拼到正文末尾；
- 返回解析引擎标签，供预览界面与分块元数据展示解析来源。
"""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from core.infra.logging_config import get_logger

logger = get_logger(__name__)

ProgressCallback = Callable[[str, int, str], Awaitable[None]]

_OOXML_IMAGE_SUFFIXES = {".docx", ".pptx", ".xlsx"}
_EMBEDDED_IMAGE_CONCURRENCY = 2
# 单份文档最多交给 OCR 的图片数量，避免超大文档耗尽 OCR 额度。
_MAX_EMBEDDED_IMAGES = 30


@dataclass(frozen=True)
class ParsedDocument:
    text: str
    parse_engine: str
    image_count: int = 0
    ocr_used: bool = False


def _is_pdf_path(path: str) -> bool:
    return str(path).lower().endswith(".pdf")


def _parse_engine_for_suffix(suffix: str, *, ocr_used: bool, image_ocr: bool) -> str:
    if suffix == ".pdf":
        return "pdf-ocr" if ocr_used else "pdf-text"
    if suffix in {".doc", ".xls", ".ppt"}:
        return "legacy-office"
    bases = {
        ".docx": "docx",
        ".xlsx": "xlsx",
        ".pptx": "pptx",
        ".html": "html",
        ".htm": "html",
        ".ipynb": "ipynb",
    }
    base = bases.get(suffix, "text")
    return f"{base}+image-ocr" if image_ocr else base


async def _ocr_embedded_images(
    user_id: str,
    images: list[Any],
) -> str:
    from rag.rag_ocr import ocr_image_bytes, resolve_ocr_config

    cfg = await resolve_ocr_config(user_id)
    if cfg is None:
        raise ValueError(
            "已开启「图片自动索引」，但未配置可用的 OCR 模型（需模型名含 ocr 或标注 "
            "ocr 能力，且密钥已填写 base_url），请在模型管理中配置后重试"
        )
    selected = images[:_MAX_EMBEDDED_IMAGES]
    sem = asyncio.Semaphore(_EMBEDDED_IMAGE_CONCURRENCY)

    async def _one(idx: int, img: Any) -> str:
        async with sem:
            return await ocr_image_bytes(
                cfg,
                img.data,
                user_id=user_id,
                name=img.name,
                mime=img.mime,
                index=idx,
            )

    results = await asyncio.gather(
        *(_one(idx, img) for idx, img in enumerate(selected)),
        return_exceptions=True,
    )
    blocks: list[str] = []
    for idx, (img, result) in enumerate(zip(selected, results, strict=False), start=1):
        if isinstance(result, BaseException):
            raise ValueError(
                f"图片自动索引失败：{img.name}：{result}，请检查 OCR 模型配置后重试"
            ) from result
        text = str(result).strip()
        if text:
            blocks.append(f"[文档图片 {idx}：{img.name}]\n{text}")
    return "\n\n".join(blocks)


async def parse_document_text(
    storage_path: str,
    user_id: str,
    plan: Any,
    *,
    on_progress: ProgressCallback | None = None,
) -> ParsedDocument:
    """统一解析文档，失败抛 ValueError（调用方决定 400 或失败落库）。"""
    from rag.rag_parsing import (
        extract_embedded_images,
        extract_text,
        legacy_format_hint,
        text_looks_garbled,
    )

    suffix = Path(storage_path).suffix.lower()
    # 解析是阻塞 CPU/IO 调用，放到线程池避免卡住事件循环。
    text = await asyncio.to_thread(extract_text, storage_path)
    ocr_used = False
    image_ocr = False

    if _is_pdf_path(storage_path):
        garbled = text_looks_garbled(text)
        ocr_error: str | None = None
        want_ocr = bool(plan.pdf_enhanced_parsing) or garbled or not text.strip()
        if want_ocr:
            if on_progress is not None:
                await on_progress("parsing", 20, "PDF 扫描页识别中（OCR）...")
            try:
                from rag.rag_ocr import ocr_pdf

                ocr_text = await ocr_pdf(
                    storage_path,
                    user_id,
                    force_ocr=bool(plan.pdf_enhanced_parsing),
                )
            except Exception as exc:
                # 自动兜底场景 OCR 失败回落文本层；
                # 用户显式开启「PDF 增强解析」时失败必须显式报错，绝不静默降级。
                ocr_error = str(exc).strip() or type(exc).__name__
                logger.exception(
                    "document parse: OCR failed | path=%s | explicit=%s",
                    storage_path,
                    bool(plan.pdf_enhanced_parsing),
                )
                ocr_text = ""
            if ocr_text.strip() and (
                garbled or len(ocr_text.strip()) > len(text.strip())
            ):
                text = ocr_text
                ocr_used = True
        if ocr_error and plan.pdf_enhanced_parsing:
            raise ValueError(
                f"PDF 增强解析失败：{ocr_error}，请检查 OCR 模型配置后重试"
            )
        if text_looks_garbled(text):
            raise ValueError(
                "PDF 文本提取结果疑似乱码，"
                + (
                    f"OCR 解析失败：{ocr_error}"
                    if ocr_error
                    else "请开启「PDF 增强解析」并配置 OCR 模型后重试"
                )
            )
        if not text.strip() and ocr_error:
            raise ValueError(f"PDF 未能提取可用文本，OCR 解析失败：{ocr_error}")

    image_count = 0
    if bool(getattr(plan, "image_index", False)) and suffix in _OOXML_IMAGE_SUFFIXES:
        images = await asyncio.to_thread(extract_embedded_images, storage_path)
        if images:
            image_count = min(len(images), _MAX_EMBEDDED_IMAGES)
            if on_progress is not None:
                await on_progress(
                    "parsing", 25, f"识别文档内嵌图片（{image_count} 张）..."
                )
            image_text = await _ocr_embedded_images(user_id, images)
            image_ocr = True
            if image_text:
                text = f"{text.rstrip()}\n\n{image_text}" if text.strip() else image_text

    if not text.strip():
        hint = legacy_format_hint(storage_path)
        raise ValueError(
            hint
            or "knowledge_item has no text content — 该文件没有可提取的文本；"
            "扫描件请先配置 OCR 模型并开启「PDF 增强解析」后重试"
        )

    return ParsedDocument(
        text=text,
        parse_engine=_parse_engine_for_suffix(
            suffix, ocr_used=ocr_used, image_ocr=image_ocr
        ),
        image_count=image_count,
        ocr_used=ocr_used or image_ocr,
    )
