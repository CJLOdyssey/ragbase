"""音频路由测试 —— 只验证鉴权前的参数/类型校验，不触网。"""

from __future__ import annotations


def _create_key(client, *, capabilities, model, model_type, base_url="https://audio.example/v1"):
    resp = client.post(
        "/api/keys",
        json={
            "provider": "custom",
            "capabilities": capabilities,
            "label": f"audio-{model}",
            "api_key": "sk-test",
            "base_url": base_url,
            "models": [model],
            "model_types": {model: model_type},
            "is_default": False,
        },
    )
    assert resp.status_code == 201
    return resp.json()["id"]


def test_speech_without_key_returns_404(client):
    resp = client.post(
        "/api/audio/speech",
        json={"model": "tts-not-exist", "input": "你好"},
    )
    assert resp.status_code == 404
    assert resp.json()["detail"]["error"]["code"] == "AUDIO_001"


def test_speech_rejects_non_tts_model(client):
    key_id = _create_key(
        client,
        capabilities=["llm"],
        model="chat-model",
        model_type="llm",
    )
    resp = client.post(
        "/api/audio/speech",
        json={"key_id": key_id, "model": "chat-model", "input": "你好"},
    )
    assert resp.status_code == 400
    assert resp.json()["detail"]["error"]["code"] == "AUDIO_002"


def test_transcription_rejects_non_audio_file(client):
    resp = client.post(
        "/api/audio/transcriptions",
        data={"model": "asr-not-exist"},
        files={"file": ("note.txt", b"hello", "text/plain")},
    )
    assert resp.status_code == 415
    assert resp.json()["detail"]["error"]["code"] == "AUDIO_005"


def test_transcription_rejects_empty_audio(client):
    resp = client.post(
        "/api/audio/transcriptions",
        data={"model": "asr-not-exist"},
        files={"file": ("empty.wav", b"", "audio/wav")},
    )
    assert resp.status_code == 415
    assert resp.json()["detail"]["error"]["code"] == "AUDIO_005"


def test_speech_returns_audio_response(client, monkeypatch):
    key_id = _create_key(
        client,
        capabilities=["tts"],
        model="tts-test",
        model_type="tts",
    )

    async def fake_speech(**_kwargs):
        return b"ID3", "audio/mpeg"

    monkeypatch.setattr("routers.audio.synthesize_speech", fake_speech)
    resp = client.post(
        "/api/audio/speech",
        json={"key_id": key_id, "model": "tts-test", "input": "你好"},
    )

    assert resp.status_code == 200
    assert resp.content == b"ID3"
    assert resp.headers["content-type"].startswith("audio/mpeg")


def test_transcription_returns_text(client, monkeypatch):
    key_id = _create_key(
        client,
        capabilities=["speech2text"],
        model="asr-test",
        model_type="speech2text",
    )

    async def fake_transcribe(**_kwargs):
        return "识别结果"

    monkeypatch.setattr("routers.audio.transcribe_audio", fake_transcribe)
    resp = client.post(
        "/api/audio/transcriptions",
        data={"key_id": key_id, "model": "asr-test"},
        files={"file": ("sample.wav", b"RIFF", "audio/wav")},
    )

    assert resp.status_code == 200
    assert resp.json() == {"text": "识别结果"}
