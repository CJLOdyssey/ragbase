"""TTS / ASR 运行时测试 —— 不触网，用假上游验证请求形状与错误映射。"""

from __future__ import annotations

from typing import Any

import pytest
from fastapi import HTTPException
from services import audio_runtime


class FakeResponse:
    def __init__(self, status_code=200, content=b"", payload=None, headers=None, text=""):
        self.status_code = status_code
        self.content = content
        self._payload = payload
        self.headers = headers or {}
        self.text = text

    def json(self):
        if self._payload is None:
            raise ValueError("not json")
        return self._payload


class FakeClient:
    def __init__(self, response: FakeResponse):
        self.response = response
        self.calls: list[dict[str, Any]] = []

    async def __aenter__(self):
        return self

    async def __aexit__(self, exc_type, exc, tb):
        return False

    async def post(self, url, *, json=None, data=None, files=None, headers=None):
        self.calls.append(
            {"url": url, "json": json, "data": data, "files": files, "headers": headers}
        )
        return self.response


async def _fake_entry(*_args, **_kwargs):
    return {
        "id": "k1",
        "provider": "custom",
        "capabilities": ["tts", "speech2text"],
        "model_types": {"tts-test": "tts", "asr-test": "speech2text"},
        "advanced_config": {
            "tts-test": {"params": {"voice": "alloy", "speed": "1.2", "timeout": "30"}},
            "asr-test": {"params": {"language": "zh", "timeout": "30"}},
        },
        "api_key": "sk-test",
        "base_url": "https://audio.example/v1",
        "models": ["tts-test", "asr-test"],
    }


@pytest.mark.asyncio
async def test_synthesize_speech_builds_openai_payload(monkeypatch):
    fake = FakeClient(
        FakeResponse(content=b"ID3", headers={"content-type": "audio/mpeg"})
    )
    monkeypatch.setattr(audio_runtime, "get_api_key_for_model", _fake_entry)
    monkeypatch.setattr(audio_runtime.httpx, "AsyncClient", lambda **_kw: fake)

    audio, media_type = await audio_runtime.synthesize_speech(
        user_id="u1",
        model="tts-test",
        text="你好",
        response_format="mp3",
    )

    assert audio == b"ID3"
    assert media_type == "audio/mpeg"
    call = fake.calls[0]
    assert call["url"] == "https://audio.example/v1/audio/speech"
    assert call["json"]["model"] == "tts-test"
    assert call["json"]["voice"] == "alloy"
    assert call["json"]["speed"] == 1.2
    assert call["headers"]["Authorization"] == "Bearer sk-test"


@pytest.mark.asyncio
async def test_transcribe_audio_builds_multipart_and_returns_text(monkeypatch):
    fake = FakeClient(FakeResponse(payload={"text": "识别结果"}))
    monkeypatch.setattr(audio_runtime, "get_api_key_for_model", _fake_entry)
    monkeypatch.setattr(audio_runtime.httpx, "AsyncClient", lambda **_kw: fake)

    text = await audio_runtime.transcribe_audio(
        user_id="u1",
        model="asr-test",
        file_name="sample.wav",
        content=b"RIFF",
        content_type="audio/wav",
    )

    assert text == "识别结果"
    call = fake.calls[0]
    assert call["url"] == "https://audio.example/v1/audio/transcriptions"
    assert call["data"]["model"] == "asr-test"
    assert call["data"]["language"] == "zh"
    assert call["files"]["file"][0] == "sample.wav"


@pytest.mark.asyncio
async def test_rejects_model_type_mismatch_before_network(monkeypatch):
    monkeypatch.setattr(audio_runtime, "get_api_key_for_model", _fake_entry)

    with pytest.raises(HTTPException) as exc:
        await audio_runtime.synthesize_speech(
            user_id="u1",
            model="asr-test",
            text="你好",
        )

    assert exc.value.status_code == 400
    assert exc.value.detail["error"]["code"] == "AUDIO_002"


@pytest.mark.asyncio
async def test_maps_upstream_error(monkeypatch):
    fake = FakeClient(
        FakeResponse(status_code=400, text='{"error":"bad voice"}')
    )
    monkeypatch.setattr(audio_runtime, "get_api_key_for_model", _fake_entry)
    monkeypatch.setattr(audio_runtime.httpx, "AsyncClient", lambda **_kw: fake)

    with pytest.raises(HTTPException) as exc:
        await audio_runtime.synthesize_speech(
            user_id="u1",
            model="tts-test",
            text="你好",
        )

    assert exc.value.status_code == 502
    assert exc.value.detail["error"]["code"] == "AUDIO_003"


@pytest.mark.asyncio
async def test_missing_key_returns_404(monkeypatch):
    async def _none(*_args, **_kwargs):
        return None

    monkeypatch.setattr(audio_runtime, "get_api_key_for_model", _none)

    with pytest.raises(HTTPException) as exc:
        await audio_runtime.synthesize_speech(
            user_id="u1",
            model="tts-test",
            text="你好",
        )

    assert exc.value.status_code == 404
    assert exc.value.detail["error"]["code"] == "AUDIO_001"
