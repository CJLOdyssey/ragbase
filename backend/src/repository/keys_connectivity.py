"""API key 连通性测试——针对提供方端点验证可用密钥。"""

import asyncio
import json
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from core.infra.safe_http import safe_request
from domain.model_types import infer_model_type

from repository.keys_crud import get_api_key_for_use

# SiliconFlow /models 的 sub_type 过滤值（官方 OpenAPI）→ 模型类型。
_SUB_TYPE_TO_MODEL_TYPE: dict[str, str] = {
    "chat": "llm",
    "embedding": "embedding",
    "reranker": "rerank",
    "speech-to-text": "speech2text",
}

# 音频模型没有 sub_type；按名称启发式分类。优先检查 ASR，
# 因为 "SenseVoice" 等名称也匹配 TTS 的 "voice" 标记。
_ASR_NAME_MARKERS = ("asr", "whisper", "paraformer", "sherpa", "sensevoice")
_TTS_NAME_MARKERS = ("tts", "voice", "speech", "cosyvoice", "edge-tts", "moss")

_FETCH_TIMEOUT = 8


async def test_api_key_connection(
    key_id: str, user_id: str, model: str | None = None
) -> dict[str, Any]:
    """测试已存储密钥的连通性。不会返回密钥本身。

    传入 ``model`` 时只校验该模型是否在当前密钥的可用列表中，
    不返回也不校验同密钥下的其他模型。
    在线程池中运行阻塞式 HTTP 调用，避免阻塞事件循环。
    """
    key_cfg = await get_api_key_for_use(key_id, user_id)
    if not key_cfg:
        return {
            "success": False,
            "message": "密钥不存在或不可用",
            "reason": "unavailable",
        }

    return await asyncio.to_thread(_test_connection_sync, key_cfg, model)


async def fetch_models_for_provider(
    provider: str,
    api_key: str,
    base_url: str | None = None,
) -> dict[str, Any]:
    """使用临时（不持久化）密钥探测提供方的 /models 端点。

    用于获取模型列表的路由，该路由绝不存储用户的原始密钥；
    返回与 :func:`test_api_key_connection` 相同结构的数据。
    """
    return await asyncio.to_thread(
        _test_connection_sync,
        {"provider": provider, "api_key": api_key, "base_url": base_url},
    )


def _test_connection_sync(
    key_cfg: dict[str, Any], model: str | None = None
) -> dict[str, Any]:
    """在线程池中通过 HTTP 同步测试 API key 连通性。"""
    endpoints = {
        "openai": "https://api.openai.com/v1/models",
        "deepseek": "https://api.deepseek.com/v1/models",
    }

    base_url = (key_cfg.get("base_url") or "").rstrip("/")

    if base_url:
        if base_url.endswith("/v1"):
            test_url = base_url + "/models"
        elif base_url.endswith("/v1/"):
            test_url = base_url[:-1] + "/models"
        else:
            test_url = base_url + "/v1/models"
    else:
        test_url = endpoints.get(key_cfg["provider"], "")

    if not test_url:
        return {"success": False, "message": "未配置服务地址", "models": [], "types": {}}

    success, models, types, message = _classify_models(
        test_url, key_cfg["api_key"], key_cfg["provider"]
    )
    if not success or not model:
        return {"success": success, "message": message, "models": models, "types": types}

    if model not in models:
        return {
            "success": False,
            "message": f"模型「{model}」不在该密钥的可用列表中",
            "models": [],
            "types": {},
        }

    model_type = types.get(model) or infer_model_type(model, key_cfg["provider"])
    root = test_url[:-len("/models")] if test_url.endswith("/models") else test_url
    probe = _probe_model(root, key_cfg["api_key"], model, model_type)
    probe["models"] = [model]
    probe["types"] = {model: model_type}
    return probe


def _probe_model(
    root: str,
    api_key: str,
    model: str,
    model_type: str,
) -> dict[str, Any]:
    """发一次最小推理请求，返回是否可用、延迟与错误原因。

    ``/models`` 只能证明密钥能列模型；这里补一次真实调用，
    避免“列表可用但推理 401/404”被当成连接成功。
    """
    payloads: dict[str, tuple[str, dict[str, Any], str]] = {
        "llm": (
            "/chat/completions",
            {
                "model": model,
                "messages": [{"role": "user", "content": "ping"}],
                "max_tokens": 1,
                "temperature": 0,
                "stream": False,
            },
            "模型「{model}」推理正常",
        ),
        "embedding": (
            "/embeddings",
            {"model": model, "input": "ping"},
            "嵌入模型「{model}」推理正常",
        ),
        "rerank": (
            "/rerank",
            {"model": model, "query": "ping", "documents": ["ping"], "top_n": 1},
            "重排模型「{model}」推理正常",
        ),
    }
    entry = payloads.get(model_type)
    if entry is None:
        return {
            "success": True,
            "message": f"模型「{model}」在可用列表中（该类型未做推理探测）",
            "latency_ms": None,
        }
    path, payload, ok_message = entry
    started = time.monotonic()
    try:
        response = safe_request(
            "POST",
            root + path,
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            json={**payload, "model": model},
            timeout=20.0,
        )
        latency = int((time.monotonic() - started) * 1000)
        if response.status_code != 200:
            return {
                "success": False,
                "message": f"推理探测失败：服务返回 HTTP {response.status_code}",
                "latency_ms": latency,
            }
        return {
            "success": True,
            "message": ok_message.format(model=model),
            "latency_ms": latency,
        }
    except Exception as exc:
        latency = int((time.monotonic() - started) * 1000)
        return {
            "success": False,
            "message": f"推理探测失败：{exc}",
            "latency_ms": latency,
        }


def _parse_models_from_response(resp: Any) -> list[str]:
    """从提供方的 /models 响应中提取模型 ID。"""
    try:
        body = json.loads(resp.read().decode())
        data = body.get("data", [])
        models = []
        for item in data:
            model_id = item.get("id", "")
            if model_id:
                models.append(model_id)
        return models
    except Exception:
        return []


def _is_siliconflow(provider: str, base_url: str) -> bool:
    """当提供方为 SiliconFlow 时返回 True（按名称或 base URL 判断）。"""
    provider_l = (provider or "").lower()
    base_l = (base_url or "").lower()
    return (
        "硅基流动" in (provider or "")
        or "siliconflow" in provider_l
        or "siliconflow" in base_l
    )


def _fetch_models_for_url(url: str, api_key: str) -> list[str]:
    """使用 Bearer 认证对 /models 风格端点发起 GET。HTTP 错误时抛异常。"""
    response = safe_request(
        "GET",
        url,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        timeout=_FETCH_TIMEOUT,
    )
    if response.status_code != 200:
        raise ConnectionError(f"服务返回 HTTP {response.status_code}")
    return _parse_models_from_response(response)


def _infer_audio_type(model_id: str) -> str:
    """对缺少 sub_type 的音频模型做启发式类型判断：tts 还是 speech2text。"""
    m = model_id.lower()
    if any(marker in m for marker in _ASR_NAME_MARKERS):
        return "speech2text"
    if any(marker in m for marker in _TTS_NAME_MARKERS):
        return "tts"
    return ""


def _classify_models(
    base_url: str, api_key: str, provider: str
) -> tuple[bool, list[str], dict[str, str], str]:
    """在单个 HTTP 阶段获取模型，并将每个模型映射到类型。

    SiliconFlow：每个 sub_type 过滤器各发一个请求，另加一个 type=audio 请求，
    并发获取。任一请求失败时，降级为单次完整列表请求，类型通过名称启发式推断；
    若降级请求也失败，则报告失败并附带底层错误消息。
    其他提供方：单次完整列表请求，类型通过名称启发式推断（infer_model_type）。
    返回 (success, models, {model_id: type}, message)。
    """

    def fetch_full() -> tuple[bool, list[str], dict[str, str], str]:
        try:
            models = _fetch_models_for_url(base_url, api_key)
            types = {m: infer_model_type(m, provider) for m in models}
            return True, models, types, "连接成功"
        except Exception as e:
            return False, [], {}, str(e)

    if not _is_siliconflow(provider, base_url):
        return fetch_full()

    queries = {sub: f"{base_url}?sub_type={sub}" for sub in _SUB_TYPE_TO_MODEL_TYPE}
    queries["audio"] = f"{base_url}?type=audio"

    buckets: dict[str, list[str]] = {}
    try:
        with ThreadPoolExecutor(max_workers=4) as pool:
            futures = {
                pool.submit(_fetch_models_for_url, url, api_key): key
                for key, url in queries.items()
            }
            buckets = {key: fut.result() for fut, key in futures.items()}
    except Exception:
        buckets = {}

    if not buckets:
        return fetch_full()

    models: list[str] = []
    types: dict[str, str] = {}
    seen: set[str] = set()
    for key, model_ids in buckets.items():
        model_type = "" if key == "audio" else _SUB_TYPE_TO_MODEL_TYPE[key]
        for model_id in model_ids:
            if model_id in seen:
                continue
            seen.add(model_id)
            models.append(model_id)
            if key == "audio":
                audio_type = _infer_audio_type(model_id)
                if audio_type:
                    types[model_id] = audio_type
            else:
                types[model_id] = model_type
    return True, models, types, "连接成功"
