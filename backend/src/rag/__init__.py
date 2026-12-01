"""RAG 引擎——分块、嵌入、向量库与检索流水线。

引擎公共 API 的精选再导出。使用方可从此处导入，也可直接从定义模块导入
（例如 ``from rag import retrieve_context`` 或
``from rag.rag_pipeline import retrieve_context``）。
"""

from rag.rag_chunking import Chunk, hierarchical_chunk, semantic_chunk
from rag.rag_embedding import EMBEDDING_MODEL, EmbeddingProvider
from rag.rag_pipeline import (
    get_vector_store,
    ingest_session_messages,
    resolve_embedding_provider,
    retrieve_context,
    retrieve_context_advanced,
    retrieve_sources,
)
from rag.rag_store import PgVectorStore

__all__ = [
    "Chunk",
    "EMBEDDING_MODEL",
    "EmbeddingProvider",
    "PgVectorStore",
    "get_vector_store",
    "hierarchical_chunk",
    "ingest_session_messages",
    "resolve_embedding_provider",
    "retrieve_context",
    # 可选高级检索（拆解 + HyDE）：需用户配置 llm 能力密钥；
    # 因每次请求最多额外 2 次 LLM 调用，不接默认主链路。
    "retrieve_context_advanced",
    "retrieve_sources",
    "semantic_chunk",
]
