"""改动行的覆盖率补齐：分块窗口上限、剪辑同步、索引锁、LLM 配置解析。

CI 的 diff-cover 要求改动行覆盖 ≥80%，这些用例专门覆盖本轮新增分支。
"""

import asyncio
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
import rag.rag_chunking as chunking
from rag.rag_chunking import hierarchical_chunk
from rag.rag_store_curation import CurationMixin
from repository.index_progress import acquire_index_lock
from tasks.index_knowledge_item import _resolve_llm_generation_config

pytestmark = pytest.mark.unit


# ── 分块：章节内窗口循环触达上限 ─────────────────────────────


def test_window_limit_hit_inside_word_windows():
    """单个章节内多次切窗时，达到上限应立即停止并告警。"""
    text = " ".join(["内容"] * 300)
    with patch.object(chunking.logger, "warning") as warn:
        chunks = hierarchical_chunk(
            text, session_id="s", child_size=10, child_overlap=0, max_chunks=3
        )
    assert len(chunks) == 3
    warn.assert_called_once()


def test_window_limit_hit_inside_char_windows():
    text = "中文无空格内容" * 60
    with patch.object(chunking.logger, "warning") as warn:
        chunks = hierarchical_chunk(
            text,
            session_id="s",
            child_size=10,
            child_overlap=0,
            max_chunks=2,
            unit="char",
        )
    assert len(chunks) == 2
    warn.assert_called_once()


# ── 剪辑：标签与名称同步 ─────────────────────────────────────


class _AsyncSessionCtx:
    def __init__(self, session):
        self._session = session

    async def __aenter__(self):
        return self._session

    async def __aexit__(self, *args):
        pass


class _SessionFactory:
    def __init__(self, session):
        self._session = session

    def __call__(self):
        return _AsyncSessionCtx(self._session)


class _TestableStore(CurationMixin):
    async def _ensure_table(self):
        pass


def test_sync_chunks_tags_executes_and_commits():
    session = MagicMock()
    session.execute = AsyncMock()
    session.commit = AsyncMock()
    with patch(
        "core.infra.database.get_session_factory",
        return_value=_SessionFactory(session),
    ):
        asyncio.run(
            _TestableStore().sync_chunks_tags("a1", "u1", ["旧"], ["新"])
        )
    session.execute.assert_awaited_once()
    params = session.execute.await_args.args[1]
    assert params == {"aid": "a1", "uid": "u1", "old_tags": ["旧"], "new_tags": ["新"]}
    session.commit.assert_awaited_once()


def test_sync_knowledge_item_name_executes_and_commits():
    session = MagicMock()
    session.execute = AsyncMock()
    session.commit = AsyncMock()
    with patch(
        "core.infra.database.get_session_factory",
        return_value=_SessionFactory(session),
    ):
        asyncio.run(_TestableStore().sync_knowledge_item_name("a1", "u1", "新名字"))
    session.execute.assert_awaited_once()
    assert session.execute.await_args.args[1]["name"] == "新名字"
    session.commit.assert_awaited_once()


# ── 索引锁 ──────────────────────────────────────────────────


def test_acquire_index_lock_true_and_false():
    redis_ok = MagicMock()
    redis_ok.set = AsyncMock(return_value=True)
    with patch("repository.index_progress.get_redis", return_value=redis_ok):
        assert asyncio.run(acquire_index_lock("a1")) is True

    redis_busy = MagicMock()
    redis_busy.set = AsyncMock(return_value=None)
    with patch("repository.index_progress.get_redis", return_value=redis_busy):
        assert asyncio.run(acquire_index_lock("a1")) is False


# ── 对话模型配置解析 ────────────────────────────────────────


def test_resolve_llm_config_uses_parser_text_model():
    row = {"api_key": "sk-1", "base_url": "https://api.example.com"}
    with (
        patch(
            "repository.keys.get_api_key_for_model",
            AsyncMock(return_value=row),
        ),
        patch("repository.keys.get_llm_config", AsyncMock(return_value=None)) as fallback,
    ):
        cfg = asyncio.run(
            _resolve_llm_generation_config("u1", {"text_model": " qwen-plus "})
        )
    assert cfg == {
        "api_key": "sk-1",
        "base_url": "https://api.example.com",
        "model": "qwen-plus",
    }
    fallback.assert_not_awaited()


def test_resolve_llm_config_falls_back_without_key():
    with (
        patch("repository.keys.get_api_key_for_model", AsyncMock(return_value=None)),
        patch(
            "repository.keys.get_llm_config",
            AsyncMock(return_value={"api_key": "kb", "model": "m"}),
        ),
    ):
        assert asyncio.run(
            _resolve_llm_generation_config("u1", {"text_model": "qwen-plus"})
        ) == {"api_key": "kb", "model": "m"}


def test_resolve_llm_config_ignores_blank_text_model():
    with (
        patch("repository.keys.get_api_key_for_model", AsyncMock()) as lookup,
        patch(
            "repository.keys.get_llm_config",
            AsyncMock(return_value={"api_key": "kb", "model": "m"}),
        ),
    ):
        cfg = asyncio.run(_resolve_llm_generation_config("u1", {"text_model": "  "}))
    assert cfg == {"api_key": "kb", "model": "m"}
    lookup.assert_not_awaited()
