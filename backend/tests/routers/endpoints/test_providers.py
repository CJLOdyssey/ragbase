class TestProviders:

    def test_list_providers(self, client):
        resp = client.get("/api/providers")
        assert resp.status_code == 200
        data = resp.json()
        assert "openai" in data
        assert "deepseek" in data
        assert "anthropic" not in data  # 无 Anthropic 原生协议适配，不再登记
        assert "dashscope" in data

    def test_provider_capabilities(self, client):
        resp = client.get("/api/providers")
        data = resp.json()
        assert "llm" in data["openai"]["capabilities"]
        assert "embedding" in data["openai"]["capabilities"]
        assert "llm" in data["deepseek"]["capabilities"]
