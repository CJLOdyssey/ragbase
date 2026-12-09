"""keys_connectivity.py 测试——连接测试与模型解析。"""

import json
import unittest.mock

from repository.keys_connectivity import (
    _classify_models,
    _parse_models_from_response,
    _test_connection_sync,
)


class TestParseModelsFromResponse:
    def test_parse_valid_response(self):
        resp = unittest.mock.MagicMock()
        resp.read.return_value = json.dumps({
            "data": [
                {"id": "gpt-4"},
                {"id": "gpt-3.5-turbo"},
                {"id": "o1-preview"},
            ]
        }).encode()
        models = _parse_models_from_response(resp)
        assert models == ["gpt-4", "gpt-3.5-turbo", "o1-preview"]

    def test_parse_empty_data(self):
        resp = unittest.mock.MagicMock()
        resp.read.return_value = json.dumps({"data": []}).encode()
        models = _parse_models_from_response(resp)
        assert models == []

    def test_parse_no_data_key(self):
        resp = unittest.mock.MagicMock()
        resp.read.return_value = json.dumps({}).encode()
        models = _parse_models_from_response(resp)
        assert models == []

    def test_parse_invalid_json(self):
        resp = unittest.mock.MagicMock()
        resp.read.return_value = b"not json"
        models = _parse_models_from_response(resp)
        assert models == []

    def test_parse_items_without_id(self):
        resp = unittest.mock.MagicMock()
        resp.read.return_value = json.dumps({
            "data": [{"name": "model1"}, {"id": ""}]
        }).encode()
        models = _parse_models_from_response(resp)
        assert models == []


class TestTestConnectionSync:
    def test_no_base_url_known_provider(self):
        result = _test_connection_sync({
            "api_key": "sk-test",
            "provider": "unknown_provider",
            "base_url": "",
        })
        assert result["success"] is False
        assert "未配置服务地址" in result["message"]

    def test_base_url_v1_suffix(self):
        with unittest.mock.patch("repository.keys_connectivity.safe_request") as mock_open:
            mock_resp = unittest.mock.MagicMock()
            mock_resp.status_code = 200
            mock_resp.read.return_value = json.dumps({"data": [{"id": "m1"}]}).encode()
            mock_resp.__enter__ = unittest.mock.MagicMock(return_value=mock_resp)
            mock_resp.__exit__ = unittest.mock.MagicMock(return_value=False)
            mock_open.return_value = mock_resp

            result = _test_connection_sync({
                "api_key": "sk-test",
                "provider": "openai",
                "base_url": "https://api.openai.com/v1",
            })
            assert result["success"] is True
            assert "m1" in result["models"]
            call_url = mock_open.call_args.args[1]
            assert "/v1/models" in call_url

    def test_base_url_v1_trailing_slash(self):
        with unittest.mock.patch("repository.keys_connectivity.safe_request") as mock_open:
            mock_resp = unittest.mock.MagicMock()
            mock_resp.status_code = 200
            mock_resp.read.return_value = json.dumps({"data": []}).encode()
            mock_resp.__enter__ = unittest.mock.MagicMock(return_value=mock_resp)
            mock_resp.__exit__ = unittest.mock.MagicMock(return_value=False)
            mock_open.return_value = mock_resp

            result = _test_connection_sync({
                "api_key": "sk-test",
                "provider": "openai",
                "base_url": "https://api.openai.com/v1/",
            })
            assert result["success"] is True

    def test_base_url_no_v1_suffix(self):
        with unittest.mock.patch("repository.keys_connectivity.safe_request") as mock_open:
            mock_resp = unittest.mock.MagicMock()
            mock_resp.status_code = 200
            mock_resp.read.return_value = json.dumps({"data": []}).encode()
            mock_resp.__enter__ = unittest.mock.MagicMock(return_value=mock_resp)
            mock_resp.__exit__ = unittest.mock.MagicMock(return_value=False)
            mock_open.return_value = mock_resp

            result = _test_connection_sync({
                "api_key": "sk-test",
                "provider": "openai",
                "base_url": "https://api.openai.com",
            })
            assert result["success"] is True
            call_url = mock_open.call_args.args[1]
            assert call_url.endswith("/v1/models")

    def test_known_provider_no_base_url(self):
        with unittest.mock.patch("repository.keys_connectivity.safe_request") as mock_open:
            mock_resp = unittest.mock.MagicMock()
            mock_resp.status_code = 200
            mock_resp.read.return_value = json.dumps({"data": [{"id": "gpt-4"}]}).encode()
            mock_resp.__enter__ = unittest.mock.MagicMock(return_value=mock_resp)
            mock_resp.__exit__ = unittest.mock.MagicMock(return_value=False)
            mock_open.return_value = mock_resp

            result = _test_connection_sync({
                "api_key": "sk-test",
                "provider": "openai",
                "base_url": "",
            })
            assert result["success"] is True
            call_url = mock_open.call_args.args[1]
            assert "api.openai.com" in call_url

    def test_model_scope_returns_only_requested_model(self):
        with unittest.mock.patch(
            "repository.keys_connectivity._classify_models",
            return_value=(
                True,
                ["gpt-4o", "gpt-4o-mini"],
                {"gpt-4o": "llm", "gpt-4o-mini": "llm"},
                "连接成功",
            ),
        ), unittest.mock.patch(
            "repository.keys_connectivity._probe_model",
            return_value={
                "success": True,
                "message": "模型「gpt-4o」推理正常",
                "latency_ms": 12,
            },
        ):
            result = _test_connection_sync(
                {"api_key": "sk-test", "provider": "openai", "base_url": ""},
                "gpt-4o",
            )
        assert result["success"] is True
        assert result["models"] == ["gpt-4o"]
        assert result["types"] == {"gpt-4o": "llm"}
        assert "gpt-4o" in result["message"]
        assert "gpt-4o-mini" not in result["models"]

    def test_model_scope_rejects_model_not_in_key(self):
        with unittest.mock.patch(
            "repository.keys_connectivity._classify_models",
            return_value=(
                True,
                ["gpt-4o"],
                {"gpt-4o": "llm"},
                "连接成功",
            ),
        ):
            result = _test_connection_sync(
                {"api_key": "sk-test", "provider": "openai", "base_url": ""},
                "gpt-4o-mini",
            )
        assert result["success"] is False
        assert result["models"] == []
        assert "不在该密钥" in result["message"]

    def test_http_non_200(self):
        with unittest.mock.patch("repository.keys_connectivity.safe_request") as mock_open:
            mock_resp = unittest.mock.MagicMock()
            mock_resp.status_code = 401
            mock_resp.__enter__ = unittest.mock.MagicMock(return_value=mock_resp)
            mock_resp.__exit__ = unittest.mock.MagicMock(return_value=False)
            mock_open.return_value = mock_resp

            result = _test_connection_sync({
                "api_key": "sk-bad",
                "provider": "openai",
                "base_url": "",
            })
            assert result["success"] is False
            assert "401" in result["message"]

    def test_connection_exception(self):
        with unittest.mock.patch("repository.keys_connectivity.safe_request", side_effect=ConnectionError("refused")):
            result = _test_connection_sync({
                "api_key": "sk-test",
                "provider": "openai",
                "base_url": "https://api.openai.com",
            })
            assert result["success"] is False
            assert "refused" in result["message"]


class TestApiKeyConnectionAsync:
    async def test_key_not_found(self, db_engine):
        from repository.keys_connectivity import test_api_key_connection
        result = await test_api_key_connection("nonexistent", "user1")
        assert result["success"] is False
        assert result["reason"] == "unavailable"
        assert "不可用" in result["message"]

    async def test_key_found_but_connection_mocked(self, db_engine):
        from repository.keys_connectivity import test_api_key_connection
        from repository.keys_crud import create_api_key
        k = await create_api_key("user1", "openai", plaintext_key="sk-test")

        with unittest.mock.patch(
            "repository.keys_connectivity._test_connection_sync",
            return_value={"success": True, "message": "ok", "models": ["gpt-4"]},
        ):
            result = await test_api_key_connection(k.id, "user1")
            assert result["success"] is True
            assert "gpt-4" in result["models"]


def _canned_response(model_ids):
    resp = unittest.mock.MagicMock()
    resp.status_code = 200
    resp.read.return_value = json.dumps({
        "data": [{"id": mid} for mid in model_ids]
    }).encode()
    resp.__enter__ = unittest.mock.MagicMock(return_value=resp)
    resp.__exit__ = unittest.mock.MagicMock(return_value=False)
    return resp


def _urlopen_side_effect(buckets, fallback=()):
    def side_effect(method, url, *args, **kwargs):
        for key, model_ids in buckets.items():
            if f"sub_type={key}" in url or f"type={key}" in url:
                return _canned_response(model_ids)
        return _canned_response(fallback)
    return side_effect


class TestClassifyModels:
    def test_chat_maps_to_llm(self):
        with unittest.mock.patch("repository.keys_connectivity.safe_request", side_effect=_urlopen_side_effect({
            "chat": ["Qwen/Qwen2.5-7B-Instruct"],
        })):
            success, models, types, message = _classify_models(
                "https://api.siliconflow.cn/v1/models", "sk-test", "siliconflow"
            )
        assert success is True
        assert message == "连接成功"
        assert "Qwen/Qwen2.5-7B-Instruct" in models
        assert types["Qwen/Qwen2.5-7B-Instruct"] == "llm"

    def test_all_sub_types_mapped(self):
        buckets = {
            "chat": ["sf/chat-1"],
            "embedding": ["sf/embed-1"],
            "reranker": ["sf/rerank-1"],
            "speech-to-text": ["sf/stt-1"],
        }
        with unittest.mock.patch("repository.keys_connectivity.safe_request", side_effect=_urlopen_side_effect(buckets)):
            success, models, types, _ = _classify_models(
                "https://api.siliconflow.cn/v1/models", "sk-test", "custom"
            )
        assert success is True
        assert set(models) == set(sum(buckets.values(), []))
        assert types == {
            "sf/chat-1": "llm",
            "sf/embed-1": "embedding",
            "sf/rerank-1": "rerank",
            "sf/stt-1": "speech2text",
        }

    def test_audio_heuristic_tts_asr_split(self):
        with unittest.mock.patch("repository.keys_connectivity.safe_request", side_effect=_urlopen_side_effect({
            "audio": [
                "FunAudioLLM/CosyVoice2-0.5B",
                "FunAudioLLM/SenseVoiceSmall",
                "Kokoro-82M",
            ],
        })):
            success, models, types, _ = _classify_models(
                "https://api.siliconflow.cn/v1/models", "sk-test", "siliconflow"
            )
        assert success is True
        assert types["FunAudioLLM/CosyVoice2-0.5B"] == "tts"
        assert types["FunAudioLLM/SenseVoiceSmall"] == "speech2text"
        assert "Kokoro-82M" in models
        assert "Kokoro-82M" not in types

    def test_audio_asr_wins_over_voice_marker(self):
        with unittest.mock.patch("repository.keys_connectivity.safe_request", side_effect=_urlopen_side_effect({
            "audio": ["iic/SenseVoiceSmall"],
        })):
            success, _, types, _ = _classify_models(
                "https://api.siliconflow.cn/v1/models", "sk-test", "siliconflow"
            )
        assert success is True
        assert types["iic/SenseVoiceSmall"] == "speech2text"

    def test_provider_detected_by_chinese_name(self):
        with unittest.mock.patch("repository.keys_connectivity.safe_request", side_effect=_urlopen_side_effect({
            "chat": ["sf/chat-1"],
        })):
            success, models, types, _ = _classify_models(
                "https://api.siliconflow.cn/v1/models", "sk-test", "硅基流动"
            )
        assert success is True
        assert types["sf/chat-1"] == "llm"
        assert "sf/chat-1" in models

    def test_base_url_detected(self):
        with unittest.mock.patch("repository.keys_connectivity.safe_request", side_effect=_urlopen_side_effect({
            "embedding": ["sf/embed-1"],
        })):
            success, _, types, _ = _classify_models(
                "https://api.siliconflow.cn/v1/models", "sk-test", "custom"
            )
        assert success is True
        assert types["sf/embed-1"] == "embedding"

    def test_non_siliconflow_single_fetch(self):
        with unittest.mock.patch("repository.keys_connectivity.safe_request", side_effect=_urlopen_side_effect(
            {}, fallback=["gpt-4", "gpt-3.5"]
        )) as mock_open:
            success, models, types, _ = _classify_models(
                "https://api.openai.com/v1/models", "sk-test", "openai"
            )
        assert success is True
        assert models == ["gpt-4", "gpt-3.5"]
        assert types == {"gpt-4": "llm", "gpt-3.5": "llm"}
        assert mock_open.call_count == 1

    def test_fetch_failure_degrades_to_single_fetch(self):
        def side_effect(method, url, *args, **kwargs):
            if "sub_type=" in url or "type=audio" in url:
                raise ConnectionError("boom")
            return _canned_response(["m1", "m2"])

        with unittest.mock.patch("repository.keys_connectivity.safe_request", side_effect=side_effect):
            success, models, types, _ = _classify_models(
                "https://api.siliconflow.cn/v1/models", "sk-test", "siliconflow"
            )
        assert success is True
        assert models == ["m1", "m2"]
        assert types == {"m1": "llm", "m2": "llm"}

    def test_partial_failure_degrades(self):
        def side_effect(method, url, *args, **kwargs):
            if "sub_type=embedding" in url:
                raise ConnectionError("boom")
            if "sub_type=" in url or "type=audio" in url:
                return _canned_response(["sf/chat-1"])
            return _canned_response(["m1"])

        with unittest.mock.patch("repository.keys_connectivity.safe_request", side_effect=side_effect):
            success, models, types, _ = _classify_models(
                "https://api.siliconflow.cn/v1/models", "sk-test", "siliconflow"
            )
        assert success is True
        assert models == ["m1"]
        assert types == {"m1": "llm"}

    def test_single_fetch_failure_reports_failure(self):
        def side_effect(req, *args, **kwargs):
            raise ConnectionError("boom")

        with unittest.mock.patch("repository.keys_connectivity.safe_request", side_effect=side_effect):
            success, models, types, message = _classify_models(
                "https://api.siliconflow.cn/v1/models", "sk-test", "siliconflow"
            )
        assert success is False
        assert models == []
        assert types == {}
        assert message == "boom"

    def test_dedup_models_across_buckets(self):
        with unittest.mock.patch("repository.keys_connectivity.safe_request", side_effect=_urlopen_side_effect({
            "chat": ["sf/shared"],
            "audio": ["sf/shared", "sf/tts-only"],
        })):
            success, models, types, _ = _classify_models(
                "https://api.siliconflow.cn/v1/models", "sk-test", "siliconflow"
            )
        assert success is True
        assert models.count("sf/shared") == 1
        assert types["sf/shared"] == "llm"


class TestTestConnectionSyncTypes:
    def test_siliconflow_connection_includes_types(self):
        with unittest.mock.patch("repository.keys_connectivity.safe_request", side_effect=_urlopen_side_effect({
            "chat": ["sf/chat-1"],
            "embedding": ["sf/embed-1"],
        })):
            result = _test_connection_sync({
                "api_key": "sk-test",
                "provider": "siliconflow",
                "base_url": "https://api.siliconflow.cn/v1",
            })
        assert result["success"] is True
        assert result["types"]["sf/chat-1"] == "llm"
        assert result["types"]["sf/embed-1"] == "embedding"

    def test_non_siliconflow_single_http_phase(self):
        with unittest.mock.patch("repository.keys_connectivity.safe_request", side_effect=_urlopen_side_effect(
            {}, fallback=["gpt-4"]
        )) as mock_open:
            result = _test_connection_sync({
                "api_key": "sk-test",
                "provider": "openai",
                "base_url": "https://api.openai.com/v1",
            })
        assert result["success"] is True
        assert result["models"] == ["gpt-4"]
        assert result["types"] == {"gpt-4": "llm"}
        assert mock_open.call_count == 1

    def test_siliconflow_degrade_failure_reports_failure(self):
        def side_effect(req, *args, **kwargs):
            raise ConnectionError("refused")

        with unittest.mock.patch("repository.keys_connectivity.safe_request", side_effect=side_effect):
            result = _test_connection_sync({
                "api_key": "sk-test",
                "provider": "siliconflow",
                "base_url": "https://api.siliconflow.cn/v1",
            })
        assert result["success"] is False
        assert result["models"] == []
        assert result["types"] == {}
        assert "refused" in result["message"]

    def test_siliconflow_degrade_success_still_ok(self):
        def side_effect(method, url, *args, **kwargs):
            if "sub_type=" in url or "type=audio" in url:
                raise ConnectionError("boom")
            return _canned_response(["sf/fallback"])

        with unittest.mock.patch("repository.keys_connectivity.safe_request", side_effect=side_effect):
            result = _test_connection_sync({
                "api_key": "sk-test",
                "provider": "siliconflow",
                "base_url": "https://api.siliconflow.cn/v1",
            })
        assert result["success"] is True
        assert result["models"] == ["sf/fallback"]
        assert result["types"] == {"sf/fallback": "llm"}

    def test_connection_failure_includes_empty_types(self):
        with unittest.mock.patch("repository.keys_connectivity.safe_request", side_effect=ConnectionError("refused")):
            result = _test_connection_sync({
                "api_key": "sk-test",
                "provider": "openai",
                "base_url": "https://api.openai.com",
            })
        assert result["success"] is False
        assert result["types"] == {}


class TestSSRFProtection:
    """SSRF 防护：用户提供的 base_url 绝不能访问内网主机。"""

    def test_loopback_rejected(self):
        result = _test_connection_sync({
            "api_key": "sk-test",
            "provider": "openai",
            "base_url": "http://127.0.0.1:8080",
        })
        assert result["success"] is False
        assert "内网" in result["message"]

    def test_private_ip_rejected(self):
        result = _test_connection_sync({
            "api_key": "sk-test",
            "provider": "openai",
            "base_url": "http://192.168.1.1",
        })
        assert result["success"] is False
        assert "内网" in result["message"]

    def test_link_local_metadata_rejected(self):
        # 云元数据端点（AWS 169.254.169.254）必须不可达。
        result = _test_connection_sync({
            "api_key": "sk-test",
            "provider": "openai",
            "base_url": "http://169.254.169.254/latest/meta-data",
        })
        assert result["success"] is False
        assert "内网" in result["message"]
