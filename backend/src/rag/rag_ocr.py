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
from typing import Any

from core.infra.logging_config import get_logger

logger = get_logger(__name__)

# 单页图片最长边限制（像素），过大先缩放，控制 token 与带宽。
_MAX_EDGE_PX = 1600
# 单次 OCR 并发页数：VL 模型吞吐有限，太高会触发限流。
_PAGE_CONCURRENCY = 2
# 单页识别失败的最大重试次数。
_MAX_RETRIES = 2

# 从密钥的 model_types / capabilities 中识别 OCR 模型的标记词。
_OCR_MODEL_HINTS = ("ocr", "paddleocr", "vl-ocr")


def _is_ocr_model(model: str, model_type: str | None) -> bool:
    lowered = (model or "").lower()
    t = (model_type or "").lower()
    return ("ocr" in lowered) or (t in ("llm",) and "ocr" in lowered)


async def resolve_ocr_config(user_id: str) -> dict[str, str] | None:
    """解析该用户的 OCR 端点：{api_key, base_url, model}。

    优先挑选 models 列表中名称含 ``ocr`` 且已启用的模型；找不到时返回 None，
    由调用方决定降级（例如提示「该文档为扫描件，未配置 OCR 模型」）。
    """
    # 跨模块复用 keys_resolve 内部的可用密钥解析（fail-closed 语义）；
    # 公开化属于契约变更，留待 key 中心重构时一并处理。
    from repository.keys_policy import is_model_enabled
    from repository.keys_resolve import _usable_key_rows  # noqa: PLC2701 — 复用内部可用密钥解析（fail-closed）

    for row in await _usable_key_rows(user_id, "llm"):
        declared = [m.strip() for m in (row.models or "").split(",") if m.strip()]
        for model in declared:
            if "ocr" not in model.lower():
                continue
            if not is_model_enabled(row.advanced_config, model):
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
            return {"api_key": api_key, "base_url": row.base_url or "", "model": model}
    return None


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
    cfg: dict[str, str], image_png: bytes, page_index: int
) -> str:
    """对单页图片做 OCR，返回识别文本（失败抛异常，由上层决定重试）。"""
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
                        "image_url": {"url": f"data:image/png;base64,{b64}"},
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


async def ocr_pdf(path: str, user_id: str) -> str:
    """对整份扫描 PDF 做逐页 OCR，拼接为带页码标记的文本。

    任一条失败路径都不静默产出空文本：模型未配置 / 全页失败时抛异常，
    让索引流程给出可读的失败原因而非把「空文档」写进向量库。
    """
    cfg = await resolve_ocr_config(user_id)
    if cfg is None:
        raise RuntimeError(
            "该 PDF 为扫描件且未配置 OCR 模型（如 deepseek-ai/DeepSeek-OCR），"
            "请在模型管理中启用后重试"
        )

    # 与 _render_page_to_png 同因：pymupdf 可选，延迟导入使其缺失时清晰报错。
    import fitz  # noqa: PLC0415

    doc = fitz.open(path)
    try:
        pages = list(doc)
        if not pages:
            return ""

        sem = asyncio.Semaphore(_PAGE_CONCURRENCY)

        async def _one(page_index: int, page: Any) -> tuple[int, str]:
            async with sem:
                png = await asyncio.to_thread(_render_page_to_png, page)
                last_err: Exception | None = None
                for attempt in range(_MAX_RETRIES + 1):
                    try:
                        text = await ocr_page(cfg, png, page_index)
                        return page_index, text.strip()
                    except Exception as exc:  # noqa: BLE001 — 单页故障重试后跳过即可，不能中断整份文档 OCR
                        last_err = exc
                        if attempt < _MAX_RETRIES:
                            await asyncio.sleep(1.0 * (attempt + 1))
                logger.warning("OCR page %d failed: %s", page_index + 1, last_err)
                return page_index, ""

        results = await asyncio.gather(
            *(_one(i, p) for i, p in enumerate(pages))
        )
    finally:
        # 必须等所有页渲染完成后再关闭 doc，否则 page 对象失效。
        doc.close()

    results.sort(key=lambda r: r[0])
    parts = [
        f"\n\n[第 {idx + 1} 页]\n{text}"
        for idx, text in results
        if text
    ]
    joined = "\n".join(parts)
    if not joined.strip():
        raise RuntimeError("OCR 未能从该 PDF 中识别出任何文字")
    return joined
