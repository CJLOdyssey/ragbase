"""扫描版文档的 OCR —— 复用已配置的 VL 模型做页面级文字识别。

当 pypdf 从 PDF 中提取不到文字（扫描件/图片型 PDF）时，走本模块：
把每一页渲染成图片，再调用已绑定的多模态模型（如
``deepseek-ai/DeepSeek-OCR`` 或 ``PaddlePaddle/PaddleOCR-VL-1.5``，均通过
SiliconFlow 的 OpenAI 兼容 ``/chat/completions`` 端点）识别文字。

设计约束（与 rag_embedding 一致）：
- 不写死模型名，从用户密钥里按 ``ocr`` 能力解析，解析不到就明确失败；
- 只复用已配置的密钥，绝不借匿名密钥或跨用户密钥；
- 逐页识别、批量并限流，单页失败可降级为跳过而非整体中断。
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
from typing import Any

from core.infra.logging_config import get_logger
from core.infra.retry_policy import is_retryable_exception, retry_delay_seconds

logger = get_logger(__name__)

# 单页图片最长边限制（像素），过大先缩放，控制 token 与带宽。
_MAX_EDGE_PX = 1600
# 单次 OCR 并发页数：VL 模型吞吐有限，太高会触发限流。
_PAGE_CONCURRENCY = 2
# 单页识别失败的最大重试次数（仅重试网络/超时/429/5xx 等瞬时故障）。
_MAX_RETRIES = 2
# 重试基础退避秒数（指数增长，上限 30s，优先遵循 Retry-After）。
_RETRY_BASE_SECONDS = 1.0
# 页面文本层字符数低于此值视为无有效文本，需要走 OCR。
_PAGE_MIN_TEXT_CHARS = 20
# 文本少于此值且整页被大图覆盖时，文本层可能只是水印/页脚，仍需 OCR。
_PAGE_SPARSE_TEXT_CHARS = 120
# 图片覆盖页面面积比例达到此阈值视为「整页图片」。
_LARGE_IMAGE_RATIO = 0.35
# 缓存键版本：OCR 提示词或图片参数调整时递增，历史缓存自然失效。
_OCR_CACHE_VERSION = "v1"

# 从密钥的 model_types / capabilities 中识别 OCR 模型的标记词。
_OCR_MODEL_HINTS = ("ocr", "paddleocr", "vl-ocr")


def _is_ocr_model(model: str, model_type: str | None) -> bool:
    lowered = (model or "").lower()
    t = (model_type or "").lower()
    return ("ocr" in lowered) or (t in ("llm",) and "ocr" in lowered)


def _is_ocr_capable_model(model: str, row_model_types: Any) -> bool:
    """判断模型是否适合做 OCR：名称含 ocr，或 model_types 明确标注了 ocr。"""
    if "ocr" in (model or "").lower():
        return True
    if isinstance(row_model_types, dict):
        declared = row_model_types.get(model)
        if isinstance(declared, str) and "ocr" in declared.lower():
            return True
    return False


async def resolve_ocr_config(user_id: str) -> dict[str, str] | None:
    """解析该用户的 OCR 端点：{api_key, base_url, model}。

    优先挑选 models 列表中名称含 ``ocr``（或 model_types 标注 ocr）且已启用的
    模型；找不到时返回 None，由调用方决定降级（例如提示「该文档为扫描件，
    未配置 OCR 模型」）。缺少 base_url 的密钥会被跳过——统一 OpenAI 协议下
    没有默认接入地址，避免拼出非法 URL 让整份文档 OCR 失败。
    """
    # 跨模块复用 keys_resolve 内部的可用密钥解析（fail-closed 语义）；
    # 公开化属于契约变更，留待 key 中心重构时一并处理。
    from repository.keys_policy import is_model_enabled
    from repository.keys_resolve import _usable_key_rows  # noqa: PLC2701 — 复用内部可用密钥解析（fail-closed）

    for row in await _usable_key_rows(user_id, "llm"):
        declared = [m.strip() for m in (row.models or "").split(",") if m.strip()]
        for model in declared:
            if not _is_ocr_capable_model(model, getattr(row, "model_types", None)):
                continue
            if not is_model_enabled(row.advanced_config, model):
                continue
            base_url = (row.base_url or "").strip()
            if not base_url:
                logger.warning(
                    "Skipping OCR key without base_url | key=%s | user=%s", row.id, user_id
                )
                continue
            from core.infra.key_vault import try_decrypt_api_key

            api_key = try_decrypt_api_key(row.encrypted_key)
            if api_key is None:
                continue
            logger.info(
                "ocr config resolved | user=%s | model=%s | key=%s",
                user_id,
                model,
                row.id,
            )
            return {"api_key": api_key, "base_url": base_url, "model": model}
    return None


def _page_text_usable(text: str) -> bool:
    """页面自带文本层是否足够好，可直接复用而无需 OCR。"""
    stripped = (text or "").strip()
    if len(stripped) < _PAGE_MIN_TEXT_CHARS:
        return False
    from rag.rag_parsing import text_looks_garbled

    return not text_looks_garbled(stripped)


def _page_needs_ocr(page: Any, layer_text: str) -> bool:
    """判断单页是否需要 OCR。

    - 文本层为空、过短或疑似乱码 → 需要 OCR；
    - 文本层看似可用，但整页主要由图片构成且文本很少（常见于扫描页上的
      水印/页眉/页脚）→ 仍走 OCR，避免整页正文漏识别；
    - 文本充足或没有大面积图片 → 直接复用文本层。
    """
    if not _page_text_usable(layer_text):
        return True
    if len(layer_text.strip()) >= _PAGE_SPARSE_TEXT_CHARS:
        return False
    try:
        infos = page.get_image_info()
        rect = page.rect
        rx0, ry0, rx1, ry1 = (
            float(rect.x0),
            float(rect.y0),
            float(rect.x1),
            float(rect.y1),
        )
        page_area = abs((rx1 - rx0) * (ry1 - ry0))
        if page_area <= 0 or not infos:
            return False
        covered = 0.0
        for info in infos:
            bbox = info.get("bbox")
            if not bbox or len(bbox) != 4:
                continue
            x0, y0, x1, y1 = (float(v) for v in bbox)
            width = max(0.0, min(rx1, x1) - max(rx0, x0))
            height = max(0.0, min(ry1, y1) - max(ry0, y0))
            covered += width * height
        return bool(covered / page_area >= _LARGE_IMAGE_RATIO)
    except Exception:  # noqa: BLE001 — 图片面积探测失败时退回文本层判断
        return False


def _cache_scope_hash(user_id: str, file_hash: str) -> str:
    """按用户隔离缓存键：同一文件不同用户不共享 OCR 缓存。"""
    return hashlib.sha256(f"{user_id}:{file_hash}".encode()).hexdigest()


def _file_sha256(path: str) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        for block in iter(lambda: fh.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def _cache_model_key(model: str) -> str:
    return f"{model}:{_OCR_CACHE_VERSION}"


async def _cache_get(file_hash: str, model: str, indexes: list[int]) -> dict[int, str]:
    """读取页级 OCR 缓存；缓存不可用时降级为无缓存，不影响 OCR 主流程。"""
    try:
        from repository.ocr_cache import get_ocr_page_texts

        return await get_ocr_page_texts(file_hash, model, indexes)
    except Exception:  # noqa: BLE001 — 缓存是加速项，故障不应阻断解析
        logger.warning("OCR page cache read failed, fallback to OCR", exc_info=True)
        return {}


async def _cache_save(file_hash: str, model: str, texts: dict[int, str]) -> None:
    try:
        from repository.ocr_cache import save_ocr_page_texts

        await save_ocr_page_texts(file_hash, model, texts)
    except Exception:  # noqa: BLE001 — 写缓存失败只影响下次复用
        logger.warning("OCR page cache write failed", exc_info=True)


def _render_page_to_png(page: Any, max_edge: int = _MAX_EDGE_PX) -> bytes:
    """把 PyMuPDF 页面渲染为 PNG 字节；超长边先缩放。"""
    rect = page.rect
    scale = 1.0
    longest = max(rect.width, rect.height)
    if longest > max_edge:
        scale = max_edge / longest
    # pymupdf 是可选依赖，未安装时整模块 import 会失败，
    # 延迟导入让 OCR 缺失只做降级，不影响其余解析路径。
    import fitz  # type: ignore[import-untyped]  # noqa: PLC0415

    matrix = fitz.Matrix(scale, scale)
    pix = page.get_pixmap(matrix=matrix, alpha=False)
    png: bytes = pix.tobytes("png")
    return png


async def ocr_page(
    cfg: dict[str, str],
    image_png: bytes,
    page_index: int,
    *,
    mime: str = "image/png",
) -> str:
    """对单张图片做 OCR，返回识别文本（失败抛异常，由上层决定重试）。"""
    from core.infra.safe_http import safe_async_request

    b64 = base64.b64encode(image_png).decode("ascii")
    url = f"{cfg['base_url'].rstrip('/')}/chat/completions"
    body = {
        "model": cfg["model"],
        "messages": [
            {
                "role": "user",
                "content": [
                    {
                        "type": "text",
                        "text": "请识别这张文档图片中的全部文字，按阅读顺序原样输出，"
                        "不要翻译、不要总结、不要添加解释。公式与图表内的文字也一并识别。",
                    },
                    {
                        "type": "image_url",
                        "image_url": {"url": f"data:{mime};base64,{b64}"},
                    },
                ],
            }
        ],
        "temperature": 0.0,
        "max_tokens": 4096,
    }
    headers = {
        "Authorization": f"Bearer {cfg['api_key']}",
        "Content-Type": "application/json",
    }
    response = await safe_async_request(
        "POST", url, headers=headers, json=body, timeout=120.0
    )
    data = response.json()
    try:
        content: str = data["choices"][0]["message"]["content"]
        return content
    except (KeyError, IndexError, TypeError) as exc:
        raise RuntimeError(f"OCR 响应格式异常: {data.get('error')}") from exc


def _normalize_image_payload(data: bytes, mime: str) -> tuple[bytes, str]:
    """把常见图片格式规整为视觉模型稳定支持的格式（PNG/JPEG/WebP）。"""
    normalized = (mime or "image/png").lower()
    if normalized in {"image/png", "image/jpeg", "image/webp"}:
        return data, normalized
    try:
        import fitz  # noqa: PLC0415

        doc = fitz.open(stream=data, filetype=None)
        try:
            if doc.page_count == 0:
                raise RuntimeError("empty image")
            page = doc[0]
            rect = page.rect
            longest = max(rect.width, rect.height)
            scale = _MAX_EDGE_PX / longest if longest > _MAX_EDGE_PX else 1.0
            pix = page.get_pixmap(matrix=fitz.Matrix(scale, scale), alpha=False)
            return pix.tobytes("png"), "image/png"
        finally:
            doc.close()
    except Exception as exc:  # noqa: BLE001 — 不支持格式时给出可定位错误
        raise RuntimeError(f"不支持的图片格式（{normalized}）：{exc}") from exc


async def ocr_image_bytes(
    cfg: dict[str, str],
    data: bytes,
    *,
    user_id: str,
    name: str,
    mime: str = "image/png",
    index: int = 0,
) -> str:
    """识别单张内嵌图片中的文字；按用户 + 图片哈希 + 模型复用缓存。"""
    payload, payload_mime = await asyncio.to_thread(_normalize_image_payload, data, mime)
    digest = hashlib.sha256(data).hexdigest()
    cache_hash = _cache_scope_hash(user_id, digest)
    cache_key = f"{_cache_model_key(cfg['model'])}:image"
    cached = await _cache_get(cache_hash, cache_key, [0])
    if 0 in cached:
        return cached[0]

    err: Exception | None = None
    for attempt in range(_MAX_RETRIES + 1):
        try:
            text = (await ocr_page(cfg, payload, index, mime=payload_mime)).strip()
            await _cache_save(cache_hash, cache_key, {0: text})
            return text
        except Exception as exc:  # noqa: BLE001 — 重试仅覆盖瞬时错误
            err = exc
            if attempt >= _MAX_RETRIES or not is_retryable_exception(exc):
                break
            await asyncio.sleep(
                retry_delay_seconds(exc, attempt, base_seconds=_RETRY_BASE_SECONDS)
            )
    raise RuntimeError(f"图片「{name}」OCR 识别失败：{err}") from err


async def ocr_pdf(path: str, user_id: str, *, force_ocr: bool = False) -> str:
    """PDF 文本提取：页级分流（文本层可用直接复用，否则走 OCR）。

    - force_ocr=False（自动兜底）：每页先读文本层，可用且非「大图+少量文本」
      的页直接采用；无文本/乱码/水印扫描页才渲染成图片做 OCR；
    - force_ocr=True（用户显式开启 PDF 增强解析）：全部页面走 OCR；
    - OCR 结果按「用户 + 文件 sha256 + 页码 + 模型」持久化缓存，预览、索引、
      重建索引共享缓存；同一用户同一页只识别一次；
    - 任一 OCR 页失败即抛异常并列出失败页码（已成功的页已写入缓存，重试只补失败页）。
    """
    cfg = await resolve_ocr_config(user_id)
    if cfg is None:
        raise RuntimeError(
            "该 PDF 为扫描件且未配置可用的 OCR 模型（需模型名含 ocr 或标注 ocr 能力，"
            "且密钥已填写 base_url），请在模型管理中配置后重试"
        )

    # 与 _render_page_to_png 同因：pymupdf 可选，延迟导入使其缺失时清晰报错。
    import fitz  # noqa: PLC0415

    doc = fitz.open(path)
    try:
        pages = list(doc)
        if not pages:
            return ""

        file_hash = await asyncio.to_thread(_file_sha256, path)
        # 缓存键按用户隔离，避免不同用户之间共享 OCR 结果
        cache_hash = _cache_scope_hash(user_id, file_hash)
        page_texts: dict[int, str] = {}
        ocr_indexes: list[int] = []
        for idx, page in enumerate(pages):
            layer = (page.get_text("text") or "").strip()
            if not force_ocr and not _page_needs_ocr(page, layer):
                page_texts[idx] = layer
            else:
                ocr_indexes.append(idx)

        cache_key = _cache_model_key(cfg["model"])
        cached = await _cache_get(cache_hash, cache_key, ocr_indexes) if ocr_indexes else {}
        page_texts.update(cached)
        pending = [i for i in ocr_indexes if i not in cached]

        failed_pages: list[int] = []
        last_error: Exception | None = None
        if pending:
            sem = asyncio.Semaphore(_PAGE_CONCURRENCY)
            # PyMuPDF 的同一 Document 不是线程安全的：渲染串行，OCR 网络请求仍并发
            render_lock = asyncio.Lock()

            async def _one(page_index: int) -> tuple[int, str, Exception | None]:
                async with sem:
                    async with render_lock:
                        png = await asyncio.to_thread(_render_page_to_png, pages[page_index])
                    err: Exception | None = None
                    for attempt in range(_MAX_RETRIES + 1):
                        try:
                            text = await ocr_page(cfg, png, page_index)
                            return page_index, text.strip(), None
                        except Exception as exc:  # noqa: BLE001 — 单页故障重试后记录失败，不中断其余页
                            err = exc
                            if attempt >= _MAX_RETRIES or not is_retryable_exception(exc):
                                break
                            await asyncio.sleep(
                                retry_delay_seconds(
                                    exc, attempt, base_seconds=_RETRY_BASE_SECONDS
                                )
                            )
                    logger.warning("OCR page %d failed: %s", page_index + 1, err)
                    return page_index, "", err

            results = await asyncio.gather(*(_one(i) for i in pending))
            fresh: dict[int, str] = {}
            for page_index, text, err in results:
                if err is not None:
                    failed_pages.append(page_index)
                    last_error = err
                elif text:
                    page_texts[page_index] = text
                    fresh[page_index] = text
            if fresh:
                await _cache_save(cache_hash, cache_key, fresh)
            if failed_pages:
                # 部分成功也算失败：已成功页已缓存，显式报错避免静默丢页
                pages_desc = "、".join(str(i + 1) for i in sorted(failed_pages))
                raise RuntimeError(
                    f"OCR 第 {pages_desc} 页识别失败（{last_error}），请重试（已成功页已缓存）"
                )
    finally:
        # 必须等所有页渲染完成后再关闭 doc，否则 page 对象失效。
        doc.close()

    parts = [
        f"\n\n[第 {idx + 1} 页]\n{page_texts[idx]}"
        for idx in sorted(page_texts)
        if page_texts[idx].strip()
    ]
    joined = "\n".join(parts)
    if not joined.strip():
        detail = f"（最后一页错误：{last_error}）" if last_error else ""
        raise RuntimeError(f"OCR 未能从该 PDF 中识别出任何文字{detail}")
    return joined
