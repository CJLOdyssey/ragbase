"""通过兼容 OpenAI 的 /images/generations 端点生成图片。

用于支持图片的模型（model_types == "image"，例如 SiliconFlow
Kwai-Kolors/Kolors）。该端点为非流式，返回临时签名 URL
（通常有效期约 1 小时）。
"""

from __future__ import annotations

from typing import Any

import httpx
from core.infra.logging_config import get_logger
from core.infra.safe_http import PinnedAsyncTransport
from domain.ssrf import validate_public_url

logger = get_logger(__name__)

DEFAULT_IMAGE_SIZE = "1024x1024"
REQUEST_TIMEOUT = httpx.Timeout(180.0, connect=15.0)


class ImageGenerationError(RuntimeError):
    """当图片提供商拒绝或生成请求失败时抛出。"""


async def generate_image(
    api_key: str,
    prompt: str,
    *,
    model: str,
    base_url: str | None = None,
    image_size: str = DEFAULT_IMAGE_SIZE,
    batch_size: int = 1,
) -> str:
    """生成一张图片并返回其 URL。

    Args:
        api_key: 提供商的 API Key（Bearer）。
        prompt: 描述图片的文本提示词。
        model: 图片模型 ID（例如 "Kwai-Kolors/Kolors"）。
        base_url: 提供商 base URL；默认为 SiliconFlow。
        image_size: 例如 "1024x1024"。
        batch_size: 图片数量；仅返回第一张。

    Raises:
        ImageGenerationError: 非 200 响应或响应体中缺少图片时抛出。
    """
    base = (base_url or "https://api.siliconflow.cn/v1").rstrip("/")
    url = f"{base}/images/generations"
    headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
    body: dict[str, Any] = {
        "model": model,
        "prompt": prompt,
        "image_size": image_size,
        "batch_size": batch_size,
    }

    logger.info("Image generation request | model=%s | prompt=%d chars", model, len(prompt))
    try:
        validate_public_url(url)
        async with httpx.AsyncClient(
            transport=PinnedAsyncTransport(),
            timeout=REQUEST_TIMEOUT,
            trust_env=False,
            proxy=None,
        ) as client:
            response = await client.post(url, headers=headers, json=body)
    except (httpx.HTTPError, ValueError) as exc:
        logger.error("Image generation transport error | host=%s", httpx.URL(url).host, exc_info=True)
        raise ImageGenerationError(f"图片生成请求失败: {exc}") from exc

    if response.status_code != 200:
        detail = response.text[:500]
        logger.error("Image generation rejected | status=%d body=%s", response.status_code, detail)
        raise ImageGenerationError(f"图片生成被拒绝 (HTTP {response.status_code})")

    try:
        payload = response.json()
    except ValueError:
        # 成功响应不是 JSON：视为服务商违反契约，
        # 而不是让原始 JSONDecodeError 泄漏到 run 管线。
        logger.error("Image generation returned non-JSON body | url=%s", url, exc_info=True)
        raise ImageGenerationError("图片生成返回格式错误") from None
    images = payload.get("images") or []
    if not images:
        raise ImageGenerationError("图片生成返回为空")
    image_url = images[0].get("url")
    if not image_url:
        raise ImageGenerationError("图片生成返回缺少 URL")
    return str(image_url)
