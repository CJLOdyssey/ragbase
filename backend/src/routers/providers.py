"""提供商定义 —— 能力、base URL 和文档地址。

通过 GET /api/providers 向前端提供供应商元数据。
能力词表统一取自 ``domain.capabilities``（6 类），不在此处维护第二套别名。

新增提供商只需更新 PROVIDERS 字典；能力值若越界，导入时即报错。
"""

from typing import Any

from domain.capabilities import VALID as VALID_CAPABILITIES
from fastapi import APIRouter

# 主流 LLM API 供应商清单。base_url 均为官方 OpenAI 兼容端点
# （核对：DeepSeek/智谱/Kimi/硅基流动 官方文档；OpenAI/MiniMax/
# xAI/Groq/Mistral/NVIDIA/OpenRouter 业界聚合实证；豆包/千帆/混元/阶跃为
# 公开信息，个别可能随厂商调整 — 用户在表单中可随时修改）。
#
# 只登记运行时真能打通的供应商：本项目所有出站请求都走 OpenAI 兼容形态
# （Authorization: Bearer + /chat/completions、/embeddings、/rerank），
# 没有 Anthropic /v1/messages 之类的原生协议适配层，故不收录 Anthropic。
PROVIDERS: dict[str, dict[str, Any]] = {
    "openai": {
        "name": "OpenAI",
        "base_url": "https://api.openai.com/v1",
        "capabilities": ["llm", "embedding"],
        "docs_url": "https://platform.openai.com/api-keys",
    },
    "deepseek": {
        "name": "DeepSeek",
        "base_url": "https://api.deepseek.com/v1",
        "capabilities": ["llm"],
        "docs_url": "https://platform.deepseek.com/api_keys",
    },
    "dashscope": {
        "name": "通义（阿里云百炼）",
        "base_url": "https://dashscope.aliyuncs.com/compatible-mode/v1",
        "capabilities": ["llm", "embedding"],
        "docs_url": "https://bailian.console.aliyun.com/#/api-key",
    },
    "zhipu": {
        "name": "智谱 GLM",
        "base_url": "https://open.bigmodel.cn/api/paas/v4",
        "capabilities": ["llm"],
        "docs_url": "https://bigmodel.cn/usercenter/proj-mgmt/apikeys",
    },
    "moonshot": {
        "name": "Kimi（月之暗面）",
        "base_url": "https://api.moonshot.cn/v1",
        "capabilities": ["llm"],
        "docs_url": "https://platform.kimi.com/console/api-keys",
    },
    "siliconflow": {
        "name": "硅基流动",
        "base_url": "https://api.siliconflow.cn/v1",
        "capabilities": ["llm", "embedding"],
        "docs_url": "https://cloud.siliconflow.cn/account/ak",
    },
    "minimax": {
        "name": "MiniMax",
        "base_url": "https://api.minimaxi.com/v1",
        "capabilities": ["llm"],
        "docs_url": "https://platform.minimaxi.com",
    },
    "volcengine": {
        "name": "豆包（火山方舟）",
        "base_url": "https://ark.cn-beijing.volces.com/api/v3",
        "capabilities": ["llm"],
        "docs_url": "https://console.volcengine.com/ark",
    },
    "qianfan": {
        "name": "百度千帆",
        "base_url": "https://qianfan.baidubce.com/v2",
        "capabilities": ["llm", "embedding"],
        "docs_url": "https://console.bce.baidu.com/qianfan/ais/console/onlineTest",
    },
    "hunyuan": {
        "name": "腾讯混元",
        "base_url": "https://api.hunyuan.cloud.tencent.com/v1",
        "capabilities": ["llm"],
        "docs_url": "https://console.cloud.tencent.com/hunyuan",
    },
    "stepfun": {
        "name": "阶跃星辰",
        "base_url": "https://api.stepfun.com/v1",
        "capabilities": ["llm"],
        "docs_url": "https://platform.stepfun.com",
    },
    "xai": {
        "name": "xAI（Grok）",
        "base_url": "https://api.x.ai/v1",
        "capabilities": ["llm"],
        "docs_url": "https://console.x.ai",
    },
    "groq": {
        "name": "Groq",
        "base_url": "https://api.groq.com/openai/v1",
        "capabilities": ["llm"],
        "docs_url": "https://console.groq.com/keys",
    },
    "google": {
        "name": "Google Gemini",
        "base_url": "https://generativelanguage.googleapis.com/v1beta/openai",
        "capabilities": ["llm"],
        "docs_url": "https://aistudio.google.com/apikey",
    },
    "mistral": {
        "name": "Mistral",
        "base_url": "https://api.mistral.ai/v1",
        "capabilities": ["llm"],
        "docs_url": "https://console.mistral.ai/api-keys",
    },
    "nvidia": {
        "name": "NVIDIA NIM",
        "base_url": "https://integrate.api.nvidia.com/v1",
        "capabilities": ["llm"],
        "docs_url": "https://build.nvidia.com",
    },
    "openrouter": {
        "name": "OpenRouter",
        "base_url": "https://openrouter.ai/api/v1",
        "capabilities": ["llm"],
        "docs_url": "https://openrouter.ai/keys",
    },
    "ollama": {
        "name": "Ollama（本地）",
        "base_url": "http://127.0.0.1:11434/v1",
        "capabilities": ["llm", "embedding"],
        "docs_url": "https://ollama.com/download",
    },
    "tavily": {
        "name": "Tavily AI Search",
        "base_url": "",
        "capabilities": ["tool"],
        "docs_url": "https://app.tavily.com",
    },
    "custom": {
        "name": "自定义",
        "base_url": "",
        # 自定义供应商由用户填写接入点，能力不做限制，统一按 6 类登记。
        "capabilities": [
            "llm",
            "embedding",
            "rerank",
            "speech2text",
            "tts",
            "tool",
        ],
        "docs_url": None,
    },
}

# 词表护栏：能力值必须落在 domain.capabilities 的 6 类内。
for _provider, _info in PROVIDERS.items():
    _unknown = set(_info["capabilities"]) - VALID_CAPABILITIES
    if _unknown:
        raise ValueError(f"供应商 {_provider} 含未知能力: {sorted(_unknown)}")

router = APIRouter(tags=["providers"])


@router.get("/api/providers")
def list_providers() -> Any:
    """返回所有已知提供商及其能力和 base URL。"""
    return PROVIDERS
