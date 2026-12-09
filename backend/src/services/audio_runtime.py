"""TTS / ASR 运行时 —— 统一走 OpenAI 兼容的音频接口。

- ``POST {base_url}/audio/speech``：文本转语音，返回音频字节。
- ``POST {base_url}/audio/transcriptions``：音频转文本，返回 ``{"text": ...}``。

模型与密钥解析复用 Key 解析层；模型类型、启用状态和 Key 能力都会在
发起上游请求前校验，避免把 chat 模型误当语音模型调用。
"""

from __future__ import annotations

import contextlib
from typing import Any, Literal

import httpx
from core.error_codes import ErrorCode, error_response
from core.infra.logging_config import get_logger
from domain.model_types import infer_model_type
from repository import get_api_key_for_model, get_api_key_for_use
from repository.keys_policy import is_model_enabled

logger = get_logger(__name__)

AudioPurpose = Literal["tts", "speech2text"]

_AUDIO_CONTENT_TYPES: dict[str, str] = {
    "mp3": "audio/mpeg",
    "opus": "audio/ogg",
    "aac": "audio/aac",
    "flac": "audio/flac",
    "wav": "audio/wav",
    "pcm": "audio/L16",
}


def _expected_capability(purpose: AudioPurpose) -> str:
    return "tts" if purpose == "tts" else "speech2text"


async def _resolve_entry(
    model: str,
    user_id: str,
    purpose: AudioPurpose,
    key_id: str | None = None,
) -> dict[str, Any]:
    entry = (
        await get_api_key_for_use(key_id, user_id)
        if key_id
        else await get_api_key_for_model(model, user_id)
    )
    if not entry:
        raise error_response(
            ErrorCode.AUDIO_KEY_NOT_FOUND,
            detail="没有找到可用于该模型的 API Key，请先在模型中心添加并启用",
        )

    if key_id:
        models = entry.get("models") or []
        if model and models and model not in models:
            raise error_response(
                ErrorCode.AUDIO_KEY_NOT_FOUND,
                detail=f"该 Key 未绑定模型「{model}」",
            )
        if not is_model_enabled(entry.get("advanced_config"), model):
            raise error_response(
                ErrorCode.AUDIO_MODEL_TYPE_INVALID,
                detail="该模型已被禁用，请在模型中心启用后重试",
            )

    model_types = entry.get("model_types") or {}
    actual = model_types.get(model) or infer_model_type(model, entry.get("provider", ""))
    if actual != purpose:
        label = "语音合成（tts）" if purpose == "tts" else "语音识别（speech2text）"
        raise error_response(
            ErrorCode.AUDIO_MODEL_TYPE_INVALID,
            detail=f"模型「{model}」的类型是 {actual}，不是{label}",
        )

    capabilities = entry.get("capabilities") or []
    expected_cap = _expected_capability(purpose)
    if capabilities and expected_cap not in capabilities:
        raise error_response(
            ErrorCode.AUDIO_MODEL_TYPE_INVALID,
            detail=f"该 Key 未开启 {expected_cap} 能力，请先在模型中心补充",
        )

    base_url = str(entry.get("base_url") or "").rstrip("/")
    if not base_url:
        raise error_response(
            ErrorCode.KEY_INVALID,
            detail="该 Key 没有配置接口地址，无法调用语音服务",
        )

    return entry


def _model_settings(entry: dict[str, Any], model: str) -> dict[str, str]:
    cfg = (entry.get("advanced_config") or {}).get(model) or {}
    params = cfg.get("params") or {}
    return {str(key): str(value) for key, value in params.items() if value not in (None, "")}


def _timeout(params: dict[str, str]) -> float:
    try:
        return max(5.0, min(float(params.get("timeout", "60")), 300.0))
    except (TypeError, ValueError):
        return 60.0


def _upstream_error(status_code: int, body: str) -> Any:
    logger.warning("Audio upstream failed | status=%s | body=%s", status_code, body[:500])
    reason = body.strip()[:200] or "上游未返回错误详情"
    return error_response(
        ErrorCode.AUDIO_UPSTREAM_ERROR,
        detail=f"语音服务返回 HTTP {status_code}：{reason}",
    )


async def synthesize_speech(
    *,
    user_id: str,
    model: str,
    text: str,
    key_id: str | None = None,
    voice: str | None = None,
    speed: float | None = None,
    response_format: str = "mp3",
) -> tuple[bytes, str]:
    """调用 OpenAI 兼容的 ``/audio/speech``，返回 (音频字节, MIME)。"""
    entry = await _resolve_entry(model, user_id, "tts", key_id)
    params = _model_settings(entry, model)
    payload: dict[str, Any] = {
        "model": model,
        "input": text,
        "response_format": response_format,
    }
    selected_voice = voice or params.get("voice")
    if selected_voice:
        payload["voice"] = selected_voice
    if speed is not None:
        payload["speed"] = speed
    elif params.get("speed"):
        with contextlib.suppress(ValueError):
            payload["speed"] = float(params["speed"])

    url = f"{str(entry['base_url']).rstrip('/')}/audio/speech"
    headers = {
        "Authorization": f"Bearer {entry['api_key']}",
        "Accept": "audio/*",
    }
    try:
        async with httpx.AsyncClient(timeout=_timeout(params)) as client:
            response = await client.post(url, json=payload, headers=headers)
    except httpx.TimeoutException:
        raise error_response(
            ErrorCode.AUDIO_UPSTREAM_ERROR,
            detail="语音合成服务超时，请稍后重试或调大超时时间",
        ) from None
    except httpx.HTTPError:
        raise error_response(
            ErrorCode.AUDIO_UPSTREAM_ERROR,
            detail="无法连接语音合成服务，请检查接口地址与网络",
        ) from None

    if response.status_code >= 400:
        raise _upstream_error(response.status_code, response.text)

    content_type = response.headers.get("content-type", "").split(";")[0].strip()
    media_type = content_type or _AUDIO_CONTENT_TYPES.get(response_format, "audio/mpeg")
    return response.content, media_type


async def transcribe_audio(
    *,
    user_id: str,
    model: str,
    file_name: str,
    content: bytes,
    content_type: str | None = None,
    key_id: str | None = None,
    language: str | None = None,
    prompt: str | None = None,
) -> str:
    """调用 OpenAI 兼容的 ``/audio/transcriptions``，返回识别文本。"""
    entry = await _resolve_entry(model, user_id, "speech2text", key_id)
    params = _model_settings(entry, model)
    selected_language = language or params.get("language")
    data: dict[str, str] = {
        "model": model,
        "response_format": "json",
    }
    if selected_language:
        data["language"] = selected_language
    if prompt:
        data["prompt"] = prompt

    url = f"{str(entry['base_url']).rstrip('/')}/audio/transcriptions"
    headers = {"Authorization": f"Bearer {entry['api_key']}"}
    files = {
        "file": (file_name, content, content_type or "application/octet-stream"),
    }
    try:
        async with httpx.AsyncClient(timeout=_timeout(params)) as client:
            response = await client.post(url, data=data, files=files, headers=headers)
    except httpx.TimeoutException:
        raise error_response(
            ErrorCode.AUDIO_UPSTREAM_ERROR,
            detail="语音识别服务超时，请稍后重试或调大超时时间",
        ) from None
    except httpx.HTTPError:
        raise error_response(
            ErrorCode.AUDIO_UPSTREAM_ERROR,
            detail="无法连接语音识别服务，请检查接口地址与网络",
        ) from None

    if response.status_code >= 400:
        raise _upstream_error(response.status_code, response.text)

    try:
        payload = response.json()
    except ValueError:
        text = response.text.strip()
    else:
        text = (
            str(payload.get("text") or payload.get("transcript") or "").strip()
            if isinstance(payload, dict)
            else ""
        )
    if not text:
        raise error_response(
            ErrorCode.AUDIO_UPSTREAM_ERROR,
            detail="语音识别服务未返回文本",
        )
    return text
