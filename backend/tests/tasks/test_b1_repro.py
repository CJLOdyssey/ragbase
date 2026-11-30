"""B1 复现脚本：统计单轮 _get_rag_context 触发的检索调用次数。

优化前：4 次（2 sources + 2 context_advanced），记录于 CHG-33 / 复现手册。
优化后：2 次（KB 1 + 记忆 1），每路一次检索同时产出 context 与 sources。

全部依赖用 mock 替代，不需要数据库或外部 API。
"""

import asyncio
from unittest.mock import AsyncMock, MagicMock, patch

_SOURCES = [
    {
        "asset_id": "asset-1",
        "asset_name": "测试素材",
        "text": "测试片段",
        "similarity": 0.9,
    }
]


def _run():
    from tasks.pipeline_utils import _get_rag_context

    cfg = {"api_key": "test-key", "model": "test-model", "base_url": "http://localhost"}
    sess = MagicMock()
    sess.knowledge_base_ids = '["kb-1"]'

    with (
        patch("rag.rag_pipeline.ensure_embedding_provider"),
        patch(
            "rag.rag_pipeline.retrieve_results_and_context",
            new=AsyncMock(return_value=("【相似度: 0.90】测试片段", _SOURCES)),
        ) as retrieve,
        patch("repository.keys.get_embedding_config", new=AsyncMock(return_value=cfg)),
        patch("repository.session_repo.get_session", new=AsyncMock(return_value=sess)),
        patch(
            "repository.assets.list_asset_ids_by_kb",
            new=AsyncMock(return_value=["asset-1"]),
        ),
        patch("repository.retrieval_logs.create_retrieval_log", new=AsyncMock()),
    ):
        context, sources = asyncio.run(
            _get_rag_context("测试问题", "sess-1", "u-1", "run-1")
        )

    return retrieve, context, sources


def test_b1_repro_call_count():
    retrieve, context, sources = _run()
    total = retrieve.call_count
    print(f"\n[B1 复现] 优化后检索调用 {total} 次（KB 1 + 记忆 1）")
    assert total == 2, f"优化后应为 2 次检索，实际 {total} 次"
    assert context and sources
    assert len(sources) <= 5


def test_b1_no_kb_only_one_call():
    """未绑定知识库时只走记忆一路，检索调用应降到 1 次。"""
    from tasks.pipeline_utils import _get_rag_context

    cfg = {"api_key": "test-key", "model": "test-model", "base_url": "http://localhost"}
    sess = MagicMock()
    sess.knowledge_base_ids = None

    with (
        patch("rag.rag_pipeline.ensure_embedding_provider"),
        patch(
            "rag.rag_pipeline.retrieve_results_and_context",
            new=AsyncMock(return_value=("context", _SOURCES)),
        ) as retrieve,
        patch("repository.keys.get_embedding_config", new=AsyncMock(return_value=cfg)),
        patch("repository.session_repo.get_session", new=AsyncMock(return_value=sess)),
        patch("repository.retrieval_logs.create_retrieval_log", new=AsyncMock()),
    ):
        context, sources = asyncio.run(_get_rag_context("测试问题", "sess-1", "u-1"))

    assert retrieve.await_count == 1
    assert context and sources


if __name__ == "__main__":
    test_b1_repro_call_count()
