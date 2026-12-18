"""向量列的 pgvector 物理类型与索引算子。

pgvector 的 HNSW / IVFFlat 对 ``vector`` 类型只支持到 2000 维，对 ``halfvec``
（fp16 存储，精度约为 float32 的千分之一）支持到 4000 维。因此列类型统一用
halfvec，让 4000 维以内的模型都能建近似索引；建表、迁移与 SQL 里的 CAST
必须引用同一组常量，避免三处各写一份而互相漂移。
"""

PG_TYPE = "halfvec"
INDEX_OPS = "halfvec_cosine_ops"
MAX_INDEX_DIM = 4000
