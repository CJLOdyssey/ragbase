"""RAG embedding provider 测试（backend/rag/rag_embedding.py）。

契约：embedding 失败必须抛出异常——禁止零向量回退，
因为它会用伪造的 embedding 静默污染向量库。
"""

import json
from unittest.mock import patch

import httpx
import pytest
import rag.rag_embedding as rag_embedding
from rag.rag_embedding import EMBEDDING_DIM, EmbeddingProvider


class _NullCache:
    """测试用空缓存，避免依赖 Redis。"""

    async def get(self, name: str):
        return None

    async def set(self, name: str, value, ttl_seconds: int = 0) -> None:
        return None


class _MemoryCache:
    """测试用内存缓存，用于验证命中行为。"""

    def __init__(self) -> None:
        self.store: dict[str, object] = {}

    async def get(self, name: str):
        return self.store.get(name)

    async def set(self, name: str, value, ttl_seconds: int = 0) -> None:
        self.store[name] = value


@pytest.fixture(autouse=True)
def _no_redis():
    with patch.object(rag_embedding, "_get_cache", return_value=_NullCache()):
        yield


def _mock_response(payload: dict) -> httpx.Response:
    return httpx.Response(200, json=payload)


class TestEmbeddingProvider:
    def test_init_defaults(self):
        # 没有默认值：model 未配置就是 None，绝不隐式假设供应商
        p = EmbeddingProvider(api_key="sk-test")
        assert p.api_key == "sk-test"
        assert p.model is None

    def test_request_batch_without_model_raises(self):
        p = EmbeddingProvider(api_key="sk-test")
        with pytest.raises(RuntimeError, match="EMBEDDING_MODEL"):
            p._request_batch(["hello"])

    def test_init_custom_model(self):
        p = EmbeddingProvider(api_key="sk", model="custom-model")
        assert p.model == "custom-model"

    def test_init_base_url(self):
        p = EmbeddingProvider(api_key="sk")
        assert p.base_url is None

    def test_default_dashscope_endpoint_constant(self):
        from rag.rag_embedding import DASHSCOPE_EMBEDDING_URL

        assert "dashscope.aliyuncs.com" in DASHSCOPE_EMBEDDING_URL

    def test_init_openai_compat_base_url(self):
        p = EmbeddingProvider(api_key="sk", base_url="https://api.siliconflow.cn/v1")
        assert p.base_url == "https://api.siliconflow.cn/v1"

    def test_request_batch_openai_compat_request(self):
        """设置 base_url → OpenAI 兼容模式：POST {base}/embeddings，input 为列表。"""
        p = EmbeddingProvider(
            api_key="sk-test", model="BAAI/bge-m3", base_url="https://api.siliconflow.cn/v1"
        )
        response = _mock_response({"data": [{"embedding": [0.1] * EMBEDDING_DIM}]})

        with patch(
            "rag.rag_embedding.safe_request", return_value=response
        ) as mock_urlopen:
            result = p._request_batch(["hello"])
            assert mock_urlopen.call_args.args[1] == "https://api.siliconflow.cn/v1/embeddings"
            body = json.loads(mock_urlopen.call_args.kwargs["content"].decode("utf-8"))
            assert body["model"] == "BAAI/bge-m3"
            assert body["input"] == ["hello"]
            assert "text_type" not in body
        assert len(result[0]) == EMBEDDING_DIM

    def test_request_batch_openai_compat_missing_data_raises(self):
        p = EmbeddingProvider(
            api_key="sk", model="test-model", base_url="https://api.siliconflow.cn/v1"
        )
        with patch("rag.rag_embedding.safe_request", return_value=_mock_response({"data": []})):
            with pytest.raises(RuntimeError, match="missing embeddings"):
                p._request_batch(["text"])

    @pytest.mark.asyncio
    async def test_embed_no_api_key_raises(self):
        p = EmbeddingProvider(api_key="")
        with pytest.raises(RuntimeError, match="API key"):
            await p.embed(["hello", "world"])

    @pytest.mark.asyncio
    async def test_embed_query_no_api_key_raises(self):
        p = EmbeddingProvider(api_key="")
        with pytest.raises(RuntimeError, match="API key"):
            await p.embed_query("hello")

    @pytest.mark.asyncio
    async def test_embed_raises_on_exception(self):
        p = EmbeddingProvider(api_key="sk-test", model="m")
        with patch.object(p, "_embed_batch_with_retry", side_effect=Exception("API down")):
            with pytest.raises(Exception, match="API down"):
                await p.embed(["test"])

    @pytest.mark.asyncio
    async def test_embed_success(self):
        p = EmbeddingProvider(api_key="sk-test", model="m")
        fake_vectors = [[0.1] * EMBEDDING_DIM, [0.2] * EMBEDDING_DIM]
        with patch.object(p, "_embed_batch_with_retry", return_value=fake_vectors):
            result = await p.embed(["hello", "world"])
            assert len(result) == 2
            assert result[0] == [0.1] * EMBEDDING_DIM
            assert result[1] == [0.2] * EMBEDDING_DIM

    @pytest.mark.asyncio
    async def test_embed_query_success(self):
        p = EmbeddingProvider(api_key="sk-test", model="m")
        fake_vector = [0.5] * EMBEDDING_DIM
        with patch.object(p, "_embed_batch_with_retry", return_value=[fake_vector]):
            result = await p.embed_query("test query")
            assert result == fake_vector

    @pytest.mark.asyncio
    async def test_embed_single_text(self):
        p = EmbeddingProvider(api_key="sk-test", model="m")
        fake_vector = [0.3] * EMBEDDING_DIM
        with patch.object(p, "_embed_batch_with_retry", return_value=[fake_vector]):
            result = await p.embed(["single text"])
            assert len(result) == 1
            assert result[0] == fake_vector

    def test_request_batch_success(self):
        p = EmbeddingProvider(api_key="sk-test", model="test-model")
        payload = {
            "output": {
                "embeddings": [
                    {"embedding": [0.1] * EMBEDDING_DIM},
                    {"embedding": [0.2] * EMBEDDING_DIM},
                ]
            }
        }
        with patch("rag.rag_embedding.safe_request", return_value=_mock_response(payload)):
            result = p._request_batch(["hello", "world"])
        assert len(result) == 2
        assert result[0] == [0.1] * EMBEDDING_DIM

    def test_request_batch_missing_output_key_raises(self):
        p = EmbeddingProvider(api_key="sk-test", model="test-model")
        with patch("rag.rag_embedding.safe_request", return_value=_mock_response({"output": {}})):
            with pytest.raises(RuntimeError, match="missing embeddings"):
                p._request_batch(["text"])

    def test_request_batch_missing_embeddings_key_raises(self):
        p = EmbeddingProvider(api_key="sk-test", model="test-model")
        payload = {"output": {"other_key": "value"}}
        with patch("rag.rag_embedding.safe_request", return_value=_mock_response(payload)):
            with pytest.raises(RuntimeError, match="missing embeddings"):
                p._request_batch(["text"])

    def test_request_batch_empty_output_raises(self):
        p = EmbeddingProvider(api_key="sk-test", model="test-model")
        with patch("rag.rag_embedding.safe_request", return_value=_mock_response({"output": None})):
            with pytest.raises(RuntimeError, match="missing embeddings"):
                p._request_batch(["text"])

    def test_request_batch_headers(self):
        p = EmbeddingProvider(api_key="sk-test-key", model="test-model")
        payload = {"output": {"embeddings": [{"embedding": [0.1] * EMBEDDING_DIM}]}}
        with patch(
            "rag.rag_embedding.safe_request", return_value=_mock_response(payload)
        ) as mock_urlopen:
            p._request_batch(["text"])
            headers = mock_urlopen.call_args.kwargs["headers"]
            assert headers["Authorization"] == "Bearer sk-test-key"
            assert headers["Content-Type"] == "application/json"

    def test_request_batch_exception_propagates(self):
        p = EmbeddingProvider(api_key="sk-test", model="test-model")
        with patch(
            "rag.rag_embedding.safe_request", side_effect=Exception("network error")
        ):
            with pytest.raises(Exception, match="network error"):
                p._request_batch(["text"])

    def test_request_batch_dashscope_body(self):
        p = EmbeddingProvider(api_key="sk", model="custom-model")
        payload = {"output": {"embeddings": [{"embedding": [0.0] * EMBEDDING_DIM}]}}
        with patch(
            "rag.rag_embedding.safe_request", return_value=_mock_response(payload)
        ) as mock_urlopen:
            p._request_batch(["hello"])
            body = json.loads(mock_urlopen.call_args.kwargs["content"].decode("utf-8"))
            assert body["model"] == "custom-model"
            assert body["input"]["texts"] == ["hello"]
            assert body["parameters"]["text_type"] == "document"

    @pytest.mark.asyncio
    async def test_embed_splits_batches(self):
        """超过单批上限时按 BATCH_SIZE 切片，顺序保持不变。"""
        p = EmbeddingProvider(api_key="sk-test", model="m")
        texts = [f"text_{i}" for i in range(70)]

        def fake(batch: list[str], kind: str) -> list[list[float]]:
            return [[float(t.split("_")[1])] * 4 for t in batch]

        with patch.object(p, "_embed_batch_with_retry", side_effect=fake) as mock_batch:
            result = await p.embed(texts)

        sizes = [len(call.args[0]) for call in mock_batch.call_args_list]
        assert sizes == [32, 32, 6]
        assert [int(v[0]) for v in result] == list(range(70))

    @pytest.mark.asyncio
    async def test_embed_retries_transient_failure(self):
        """首次失败应重试并最终成功。"""
        p = EmbeddingProvider(api_key="sk-test", model="m")
        with patch.object(rag_embedding, "RETRY_BASE_SECONDS", 0), patch.object(
            p, "_request_batch", side_effect=[RuntimeError("500"), [[0.7] * 4]]
        ) as mock_request:
            result = await p.embed(["one"])
        assert mock_request.call_count == 2
        assert result[0] == [0.7] * 4

    @pytest.mark.asyncio
    async def test_embed_raises_after_retries_exhausted(self):
        """重试耗尽后抛 RuntimeError，并记一次失败计数。"""
        p = EmbeddingProvider(api_key="sk-test", model="m")
        with patch.object(rag_embedding, "RETRY_BASE_SECONDS", 0), patch.object(
            rag_embedding, "MAX_RETRIES", 1
        ), patch.object(p, "_request_batch", side_effect=RuntimeError("boom")):
            with pytest.raises(RuntimeError, match="embedding request failed"):
                await p.embed(["one"])

    @pytest.mark.asyncio
    async def test_embed_hits_cache_on_repeat(self):
        """同一文本第二次调用命中缓存，不再外呼。"""
        p = EmbeddingProvider(api_key="sk-test", model="m")
        cache = _MemoryCache()
        with patch.object(rag_embedding, "_get_cache", return_value=cache), patch.object(
            p, "_embed_batch_with_retry", return_value=[[0.4] * 4]
        ) as mock_batch:
            first = await p.embed(["repeat me"])
            second = await p.embed(["repeat me"])

        assert mock_batch.call_count == 1
        assert first == second == [[0.4] * 4]

    @pytest.mark.asyncio
    async def test_embed_dedupes_within_call(self):
        """同一次调用里的重复文本只外呼一次，返回长度不变。"""
        p = EmbeddingProvider(api_key="sk-test", model="m")
        with patch.object(p, "_embed_batch_with_retry", return_value=[[0.1] * 4, [0.2] * 4]) as mock_batch:
            result = await p.embed(["a", "a", "b"])
        assert len(mock_batch.call_args_list[0].args[0]) == 2
        assert result == [[0.1] * 4, [0.1] * 4, [0.2] * 4]


class TestFitDimension:
    def test_openai_compat_truncates_and_normalizes_long_vector(self):
        p = EmbeddingProvider(
            api_key="sk-test", model="Qwen/Qwen3-VL-Embedding-8B", base_url="https://api.siliconflow.cn/v1"
        )
        payload = {"data": [{"embedding": [2.0] * (EMBEDDING_DIM * 2)}]}
        with patch("rag.rag_embedding.safe_request", return_value=_mock_response(payload)):
            result = p._request_batch(["hello"])
        assert len(result[0]) == EMBEDDING_DIM
        norm = sum(v * v for v in result[0]) ** 0.5
        assert abs(norm - 1.0) < 1e-6

    def test_dashscope_truncates_long_vector(self):
        p = EmbeddingProvider(api_key="sk-test", model="long-vector-model")
        payload = {"output": {"embeddings": [{"embedding": [0.5] * (EMBEDDING_DIM * 2)}]}}
        with patch("rag.rag_embedding.safe_request", return_value=_mock_response(payload)):
            result = p._request_batch(["hello"])
        assert len(result[0]) == EMBEDDING_DIM

    def test_short_vector_zero_pads_to_target(self):
        """低维模型（如 bge-m3 1024 维）末尾补零：内积/范数不变，余弦距离等价。"""
        p = EmbeddingProvider(api_key="sk-test", model="tiny-model", base_url="https://x/v1")
        payload = {"data": [{"embedding": [0.1] * 8}]}
        with patch("rag.rag_embedding.safe_request", return_value=_mock_response(payload)):
            result = p._request_batch(["hello"])
        assert len(result[0]) == EMBEDDING_DIM
        assert result[0][:8] == [0.1] * 8
        assert all(v == 0.0 for v in result[0][8:])


class TestProbeNativeDim:
    """启动期自检要读「模型本来输出多少维」，探测请求不能携带 dimensions。"""

    def test_openai_compat_reads_raw_length(self):
        p = EmbeddingProvider(api_key="sk-test", model="m", base_url="https://x/v1")
        payload = {"data": [{"embedding": [0.1] * 4096}]}
        with patch(
            "rag.rag_embedding.safe_request", return_value=_mock_response(payload)
        ) as req:
            assert p.probe_native_dim() == 4096
        body = json.loads(req.call_args.kwargs["content"].decode("utf-8"))
        assert "dimensions" not in body

    def test_dashscope_reads_raw_length(self):
        p = EmbeddingProvider(api_key="sk-test", model="m")
        payload = {"output": {"embeddings": [{"embedding": [0.1] * 1024}]}}
        with patch("rag.rag_embedding.safe_request", return_value=_mock_response(payload)):
            assert p.probe_native_dim() == 1024

    def test_missing_model_raises(self):
        p = EmbeddingProvider(api_key="sk-test")
        with pytest.raises(RuntimeError, match="EMBEDDING_MODEL"):
            p.probe_native_dim()


class TestDimensionNegotiation:
    """按模型协商输出维度：先带 dimensions，被拒后去掉重试，最后本地收敛。"""

    def test_openai_compat_sends_target_dimensions(self, monkeypatch):
        rag_embedding._MODELS_WITHOUT_DIMENSION_PARAM.clear()
        p = EmbeddingProvider(api_key="sk-test", model="Qwen/Qwen3-Embedding-8B", base_url="https://x/v1")
        response = _mock_response({"data": [{"embedding": [0.1] * rag_embedding.EMBEDDING_DIM}]})
        with patch("rag.rag_embedding.safe_request", return_value=response) as mock_req:
            p._request_batch(["hello"])
        body = json.loads(mock_req.call_args.kwargs["content"].decode("utf-8"))
        assert body["dimensions"] == rag_embedding.EMBEDDING_DIM

    def test_dimensions_rejected_falls_back_without_param(self, monkeypatch):
        rag_embedding._MODELS_WITHOUT_DIMENSION_PARAM.clear()
        p = EmbeddingProvider(api_key="sk-test", model="legacy-model", base_url="https://x/v1")
        ok = _mock_response({"data": [{"embedding": [0.1] * 4096}]})
        with patch(
            "rag.rag_embedding.safe_request",
            side_effect=[Exception("400 invalid parameter: dimensions unsupported"), ok],
        ) as mock_req:
            result = p._request_batch(["hello"])
        assert mock_req.call_count == 2
        second_body = json.loads(mock_req.call_args_list[1].kwargs["content"].decode("utf-8"))
        assert "dimensions" not in second_body
        assert len(result[0]) == rag_embedding.EMBEDDING_DIM
        # 被拒一次后记住该模型，后续批次不再多花一次外呼
        assert "legacy-model" in rag_embedding._MODELS_WITHOUT_DIMENSION_PARAM

    def test_generic_400_without_dimension_word_falls_back(self, monkeypatch):
        """SiliconFlow 对 dimensions 只回通用 400（code 20015，文案无 dimension）。"""
        rag_embedding._MODELS_WITHOUT_DIMENSION_PARAM.clear()
        p = EmbeddingProvider(
            api_key="sk-test", model="Qwen/Qwen3-VL-Embedding-8B", base_url="https://x/v1"
        )
        request = httpx.Request("POST", "https://x/v1/embeddings")
        rejected = httpx.HTTPStatusError(
            "Client error '400 Bad Request' for url 'https://x/v1/embeddings'",
            request=request,
            response=httpx.Response(400, request=request),
        )
        ok = _mock_response({"data": [{"embedding": [0.1] * 4096}]})
        with patch(
            "rag.rag_embedding.safe_request", side_effect=[rejected, ok]
        ) as mock_req:
            result = p._request_batch(["hello"])
        assert mock_req.call_count == 2
        second_body = json.loads(mock_req.call_args_list[1].kwargs["content"].decode("utf-8"))
        assert "dimensions" not in second_body
        assert len(result[0]) == rag_embedding.EMBEDDING_DIM
        assert p.model in rag_embedding._MODELS_WITHOUT_DIMENSION_PARAM

    def test_fallback_failure_does_not_mark_model(self, monkeypatch):
        """去掉 dimensions 仍失败：异常上抛，且不能把模型误记为不支持。"""
        rag_embedding._MODELS_WITHOUT_DIMENSION_PARAM.clear()
        p = EmbeddingProvider(api_key="sk-test", model="still-bad", base_url="https://x/v1")
        with patch(
            "rag.rag_embedding.safe_request",
            side_effect=[Exception("400 bad request"), Exception("400 bad request again")],
        ):
            with pytest.raises(Exception, match="again"):
                p._request_batch(["hello"])
        assert "still-bad" not in rag_embedding._MODELS_WITHOUT_DIMENSION_PARAM

    def test_other_errors_are_not_swallowed(self, monkeypatch):
        rag_embedding._MODELS_WITHOUT_DIMENSION_PARAM.clear()
        p = EmbeddingProvider(api_key="sk-test", model="m2", base_url="https://x/v1")
        with patch("rag.rag_embedding.safe_request", side_effect=Exception("502 bad gateway")):
            with pytest.raises(Exception, match="502"):
                p._request_batch(["hello"])
