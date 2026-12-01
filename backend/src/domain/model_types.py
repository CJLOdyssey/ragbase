"""模型类型推断 —— 按名称对模型 id 做启发式分类。

不依赖 repository/router 的纯函数，由 models 路由和
密钥连通性分类共用。
"""

EMBEDDING_PREFIXES = ("text-embedding", "embedding", "bge-", "m3e-", "jina-embeddings")
RERANK_PREFIXES = ("rerank", "bge-reranker")


def infer_model_type(model: str, provider: str) -> str:
    """将模型 id 归类为 embedding/rerank/speech2text/tts/moderation/tool/llm。"""
    m = model.lower()
    # Match on the basename (after org/namespace prefix like "BAAI/"), since
    # real model ids carry a prefix (e.g. "BAAI/bge-m3") that would otherwise
    # defeat startswith checks. Substring checks ("embed", "asr") stay on the
    # full name to avoid over-matching vendor names.
    base = m.rsplit("/", 1)[-1]
    if base.startswith(EMBEDDING_PREFIXES) or "embed" in m:
        return "embedding"
    if base.startswith(RERANK_PREFIXES) or "rerank" in m:
        return "rerank"
    if base.startswith(("whisper", "paraformer", "sherpa")) or "asr" in m:
        return "speech2text"
    if base.startswith(("tts", "edge-tts")) or "voice" in m:
        return "tts"
    if "moderation" in m:
        return "moderation"
    if provider in ("tavily", "stability"):
        return "tool"
    return "llm"
