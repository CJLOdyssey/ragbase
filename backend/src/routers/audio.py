"""TTS / ASR 路由 —— 供模型中心语音测试与后续会话语音输入复用。

接口保持 OpenAI 兼容形态，前端只需把 ``key_id`` 与模型名传进来，
密钥解析、模型类型校验和上游错误转换都在服务层完成。
"""

from pathlib import Path
from typing import Literal

from auth import get_user_id
from core.error_codes import ErrorCode, error_response
from fastapi import APIRouter, File, Form, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from services.audio_runtime import synthesize_speech, transcribe_audio

router = APIRouter(tags=["audio"])

MAX_AUDIO_BYTES = 25 * 1024 * 1024
_AUDIO_EXTENSIONS = {
    ".mp3",
    ".wav",
    ".m4a",
    ".ogg",
    ".oga",
    ".webm",
    ".flac",
    ".aac",
    ".opus",
}


class SpeechRequest(BaseModel):
    key_id: str | None = None
    model: str = Field(..., min_length=1, max_length=255)
    input: str = Field(..., min_length=1, max_length=4096)
    voice: str | None = Field(default=None, max_length=128)
    speed: float | None = Field(default=None, ge=0.25, le=4)
    response_format: Literal["mp3", "opus", "aac", "flac", "wav", "pcm"] = "mp3"


@router.post("/api/audio/speech")
async def speech(payload: SpeechRequest, request: Request) -> Response:
    user_id = get_user_id(request)
    audio, media_type = await synthesize_speech(
        user_id=user_id,
        model=payload.model,
        text=payload.input,
        key_id=payload.key_id,
        voice=payload.voice,
        speed=payload.speed,
        response_format=payload.response_format,
    )
    return Response(content=audio, media_type=media_type)


@router.post("/api/audio/transcriptions")
async def transcriptions(
    request: Request,
    file: UploadFile = File(...),
    model: str = Form(...),
    key_id: str | None = Form(default=None),
    language: str | None = Form(default=None),
    prompt: str | None = Form(default=None),
) -> dict[str, str]:
    user_id = get_user_id(request)
    filename = Path(file.filename or "audio").name
    suffix = Path(filename).suffix.lower()
    content_type = (file.content_type or "").lower()

    if (content_type and not content_type.startswith("audio/")) and suffix not in _AUDIO_EXTENSIONS:
        raise error_response(
            ErrorCode.AUDIO_FILE_TYPE_INVALID,
            detail="请上传 mp3、wav、m4a、ogg、webm、flac、aac 或 opus 音频",
        )

    content = await file.read()
    if len(content) > MAX_AUDIO_BYTES:
        raise error_response(
            ErrorCode.AUDIO_FILE_TOO_LARGE,
            detail="音频文件不能超过 25MB",
        )
    if not content:
        raise error_response(
            ErrorCode.AUDIO_FILE_TYPE_INVALID,
            detail="音频文件为空",
        )

    text = await transcribe_audio(
        user_id=user_id,
        model=model,
        file_name=filename,
        content=content,
        content_type=content_type or None,
        key_id=key_id,
        language=language,
        prompt=prompt,
    )
    return {"text": text}
