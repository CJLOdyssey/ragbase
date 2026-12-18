"""RAG 流水线的嵌入提供方（DashScope / OpenAI 兼容）。"""

import asyncio
import hashlib
import json
import os
import time
from typing import Any, cast

from core.env import env_int
from core.infra.logging_config import get_logger
from core.infra.metrics import (
    embedding_calls_total,
    embedding_duration_seconds,
    embedding_failures_total,
)
from core.infra.safe_http import safe_request

logger = get_logger(__name__)


def _looks_like_dimension_rejection(exc: Exception) -> bool:
    """判断异常是否来自「提供方不认 dimensions 参数」，用于去掉参数重试。

    部分提供方会点名 dimension（OpenAI 等）；另一些（如 SiliconFlow 的
    Qwen3-VL-Embedding）只回通用 400``code 20015``，文案里没有 dimension。
    因此只要请求带了 dimensions 且被 HTTP 400/422 拒绝就降级重试一次，
    是否真的不支持由「去掉参数后能否成功」确认。
    """
    response = getattr(exc, "response", None)
    if getattr(response, "status_code", None) in (400, 422):
        return True
    message = str(exc).lower()
    if "dimension" in message and any(
        token in message for token in ("unknown", "unexpected", "unsupported", "invalid")
    ):
        return True
    # 非 httpx 异常（测试替身/自定义包装）只带通用 400 文案时同样按被拒处理
    return "400 bad request" in message or "400 invalid" in message


def _fit_dimension(vector: list[float], *, model: str) -> list[float]:
    """把提供方返回的向量收敛到入库维度 EMBEDDING_DIM。

    - 等于目标维度：原样返回；
    - 大于目标维度（如 Qwen3-Embedding 等 Matryoshka 模型默认返回 4096 维）：
      取前 EMBEDDING_DIM 维并做 L2 归一化，保证余弦距离可用；
    - 小于目标维度（如 bge-m3 的 1024 维）：末尾补零到 EMBEDDING_DIM。
      补零不改变内积、L2 范数，也不改变欧氏/余弦距离（零分量贡献为 0），
      所以同一模型内的检索排序与原生维度完全等价，只多占一点存储。
    """
    if len(vector) == EMBEDDING_DIM:
        return vector
    if len(vector) < EMBEDDING_DIM:
        return list(vector) + [0.0] * (EMBEDDING_DIM - len(vector))
    truncated = list(vector[:EMBEDDING_DIM])
    norm = sum(value * value for value in truncated) ** 0.5
    if norm > 0:
        truncated = [value / norm for value in truncated]
    return truncated

# 不设默认值：未配置 EMBEDDING_MODEL 即表示嵌入未配置，
# 必须在调用时明确报错——绝不能默默假定某个提供方。
EMBEDDING_MODEL = os.environ.get("EMBEDDING_MODEL")

# 维度探测使用的固定短文本（内容无关，只关心输出长度）。
PROBE_TEXT = "dimension probe"
# 入库目标维度：向量表列宽在建表时按它固化，因此只能部署级配置
# （设 EMBEDDING_DIM 后需迁移表结构并重新索引），不能按模型逐条变化。
# 默认 4000：Qwen3-Embedding 系列原生 4096 维，经 MRL 取 4000 维即可；
# 4000 也是 halfvec 的 HNSW 索引上限（vector 只有 2000），因此 4000 维以内
# 都能走近似索引。想更省存储/更快可调成 1024/1536，改后需重建向量。
EMBEDDING_DIM = max(1, env_int("EMBEDDING_DIM", 4000))
# 明确不支持 dimensions 参数的模型：协商被拒后记住，后续批次不再多花一次外呼。
_MODELS_WITHOUT_DIMENSION_PARAM: set[str] = set()
DASHSCOPE_EMBEDDING_URL = (
    "https://dashscope.aliyuncs.com/api/v1/services/embeddings/text-embedding/text-embedding"
)

# provider 对单次输入条数有上限，超了直接 400；按批发送更稳
BATCH_SIZE = max(1, env_int("EMBEDDING_BATCH_SIZE", 32))
MAX_RETRIES = max(0, env_int("EMBEDDING_MAX_RETRIES", 3))
RETRY_BASE_SECONDS = 0.4
# 文档向量长期有效，查询向量短缓存即可
DOC_TTL_SECONDS = env_int("EMBEDDING_CACHE_TTL", 86400)
QUERY_TTL_SECONDS = env_int("EMBEDDING_QUERY_CACHE_TTL", 600)


def _cache_key(model: str, text: str) -> str:
    """按模型与文本内容生成缓存键，模型不同不会命中同一份向量。"""
    digest = hashlib.sha256(text.encode("utf-8")).hexdigest()
    return f"emb:v2:{model}:{digest}"


class EmbeddingProvider:
    """通过 HTTP API 进行嵌入——DashScope 原生协议或任意 OpenAI 兼容端点。

    ``base_url=None`` 使用旧版 DashScope 协议（原生请求结构）。
    设置了 ``base_url``（如 https://api.siliconflow.cn/v1）时使用 OpenAI 兼容协议：
    POST {base_url}/embeddings，请求体为 {"model", "input": [...]}。
    """

    def __init__(
        self,
        api_key: str,
        model: str | None = None,
        base_url: str | None = None,
    ):
        self.api_key = api_key
        self.model = model
        self.base_url = base_url

    async def embed(
        self, texts: list[str], kind: str = "document"
    ) -> list[list[float]]:
        """批量嵌入文本列表，每个文本返回一个向量。

        重复文本只外呼一次；命中缓存的不外呼。任何失败都会抛出
        RuntimeError——调用方必须处理；零向量回退会悄悄用伪造的嵌入污染向量库。
        """
        if not self.api_key:
            raise RuntimeError("RAG embedding unavailable: no API key configured")
        if not self.model:
            raise RuntimeError("RAG embedding unavailable: EMBEDDING_MODEL not configured")
        if not texts:
            return []

        cache = _get_cache()
        ttl = QUERY_TTL_SECONDS if kind == "query" else DOC_TTL_SECONDS

        # 去重 + 查缓存，未命中的文本才需要外呼
        unique = list(dict.fromkeys(texts))
        vectors: dict[str, list[float]] = {}
        pending: list[str] = []
        for text in unique:
            cached = await cache.get(_cache_key(self.model, text))
            if cached is not None:
                vectors[text] = cached
            else:
                pending.append(text)

        for start in range(0, len(pending), BATCH_SIZE):
            batch = pending[start : start + BATCH_SIZE]
            batch_vectors = await asyncio.to_thread(
                self._embed_batch_with_retry, batch, kind
            )
            for text, vector in zip(batch, batch_vectors, strict=True):
                vectors[text] = vector
                await cache.set(_cache_key(self.model, text), vector, ttl_seconds=ttl)

        return [vectors[text] for text in texts]

    def _embed_batch_with_retry(self, texts: list[str], kind: str) -> list[list[float]]:
        """在线程池中执行单批请求，瞬时故障按指数退避重试。"""
        last_error: Exception | None = None
        for attempt in range(MAX_RETRIES + 1):
            # 每次真正发起外呼都计数，失败也计入，便于观察重试放大
            embedding_calls_total.labels(kind=kind).inc()
            started = time.perf_counter()
            try:
                return self._request_batch(texts)
            except Exception as exc:  # noqa: BLE001 — 重试须吞掉提供方任意瞬时故障（网络/HTTP/解析），收窄类型会漏故障
                last_error = exc
                if attempt >= MAX_RETRIES:
                    break
                delay = RETRY_BASE_SECONDS * (2**attempt)
                logger.warning(
                    "embedding batch failed (attempt %d/%d): %s — retry in %.1fs",
                    attempt + 1,
                    MAX_RETRIES + 1,
                    exc,
                    delay,
                )
                time.sleep(delay)
            finally:
                embedding_duration_seconds.labels(kind=kind).observe(
                    time.perf_counter() - started
                )
        embedding_failures_total.labels(kind=kind).inc()
        raise RuntimeError(f"embedding request failed: {last_error}") from last_error

    def _post(self, url: str, body: dict[str, Any]) -> dict[str, Any]:
        """发送一次嵌入请求并解出 JSON（鉴权头与时序固定在这里）。"""
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }
        response = safe_request(
            "POST",
            url,
            headers=headers,
            content=json.dumps(body).encode("utf-8"),
            timeout=30,
        )
        return cast(dict[str, Any], json.loads(response.read().decode("utf-8")))

    def _request_batch(self, texts: list[str]) -> list[list[float]]:
        """发送单批嵌入请求并解析向量。

        OpenAI 兼容端点额外携带 ``dimensions``，让支持 Matryoshka 的模型
        （如 Qwen3-Embedding、text-embedding-3）直接按系统维度输出；
        提供方不认这个参数（点名拒绝或通用 400/422）时去掉重发一次，
        重试成功才记住该模型，最后退回本地截断/补零。
        """
        if not self.model:
            raise RuntimeError("RAG embedding unavailable: EMBEDDING_MODEL not configured")
        if self.base_url:
            url = f"{self.base_url.rstrip('/')}/embeddings"
            body: dict[str, Any] = {"model": self.model, "input": texts}
            if self.model not in _MODELS_WITHOUT_DIMENSION_PARAM:
                body["dimensions"] = EMBEDDING_DIM
            try:
                result = self._post(url, body)
            except Exception as exc:  # noqa: BLE001 — 只要不是参数被拒就必须原样上抛
                if "dimensions" not in body or not _looks_like_dimension_rejection(exc):
                    raise
                logger.info(
                    "embedding model %s 拒绝了 dimensions 参数，去掉后重试：%s",
                    self.model,
                    str(exc).splitlines()[0][:160],
                )
                body.pop("dimensions", None)
                result = self._post(url, body)
                # 只有去掉参数确实成功才记住该模型；二次仍失败不误记为不支持
                _MODELS_WITHOUT_DIMENSION_PARAM.add(self.model)
            response_key = "data"
        else:
            url = DASHSCOPE_EMBEDDING_URL
            body = {
                "model": self.model,
                "input": {"texts": texts},
                "parameters": {"text_type": "document"},
            }
            result = self._post(url, body)
            response_key = "output.embeddings"

        if response_key == "data":
            embeddings = result.get("data") or []
            if not embeddings or "embedding" not in embeddings[0]:
                raise RuntimeError("embedding response missing embeddings")
            return [
                _fit_dimension(e["embedding"], model=self.model or "")
                for e in embeddings
            ]

        if result.get("output") and result["output"].get("embeddings"):
            return [
                _fit_dimension(e["embedding"], model=self.model or "")
                for e in result["output"]["embeddings"]
            ]
        raise RuntimeError("DashScope embedding response missing embeddings")

    def probe_native_dim(self) -> int:
        """探测模型的原生输出维度：请求不带 dimensions，直接读响应长度。

        启动期自检用：拿到「模型本来输出多少维」，才能判断当前
        EMBEDDING_DIM 是等维、截断（高维）还是补零（低维）。
        """
        if not self.model:
            raise RuntimeError("EMBEDDING_MODEL not configured")
        if self.base_url:
            result = self._post(
                f"{self.base_url.rstrip('/')}/embeddings",
                {"model": self.model, "input": [PROBE_TEXT]},
            )
            rows = result.get("data") or []
            vector = rows[0].get("embedding") if rows else None
        else:
            result = self._post(
                DASHSCOPE_EMBEDDING_URL,
                {
                    "model": self.model,
                    "input": {"texts": [PROBE_TEXT]},
                    "parameters": {"text_type": "document"},
                },
            )
            rows = (result.get("output") or {}).get("embeddings") or []
            vector = rows[0].get("embedding") if rows else None
        if not vector:
            raise RuntimeError("embedding response missing embeddings")
        return len(vector)

    async def embed_query(self, query: str) -> list[float]:
        """嵌入单个查询字符串，返回一个向量。"""
        embeddings = await self.embed([query], kind="query")
        return embeddings[0]


def _get_cache() -> Any:
    """取缓存实例；Redis 未就绪时返回空实现，保证外呼路径不受影响。"""
    from core.infra.cache import get_cache

    return get_cache()
