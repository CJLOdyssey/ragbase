"""chunk 人工筛选 mixin 测试（rag/rag_store_curation.py）。"""

import hashlib
import json
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from rag.rag_store_curation import (
    CurationMixin,
    _hash_chunk_id,
    _vector_literal,
)


class _AsyncSessionCtx:
    def __init__(self, session: AsyncMock):
        self._session = session

    async def __aenter__(self):
        return self._session

    async def __aexit__(self, *args):
        pass


class _SessionFactory:
    def __init__(self, session: AsyncMock):
        self._session = session

    def __call__(self):
        return _AsyncSessionCtx(self._session)


class _TestableStore(CurationMixin):
    """用于测试的具体子类——提供 _ensure_table 桩。"""

    async def _ensure_table(self):
        pass


def _patch_db(session: AsyncMock):
    factory = _SessionFactory(session)
    return patch("core.infra.database.get_session_factory", return_value=factory)


# ── 纯函数 ────────────────────────────────────────────────────


class TestVectorLiteral:
    def test_basic(self):
        assert _vector_literal([1.0, 2.0, 3.0]) == "[1.0,2.0,3.0]"

    def test_single(self):
        assert _vector_literal([0.5]) == "[0.5]"

    def test_empty(self):
        assert _vector_literal([]) == "[]"

    def test_negative_values(self):
        assert _vector_literal([-1.5, 0.0, 2.5]) == "[-1.5,0.0,2.5]"

    def test_many_dims(self):
        v = [0.1 * i for i in range(10)]
        result = _vector_literal(v)
        assert result.startswith("[")
        assert result.endswith("]")
        assert result.count(",") == 9


class TestHashChunkId:
    def test_no_salt(self):
        expected = hashlib.sha256(b"hello").hexdigest()[:16]
        assert _hash_chunk_id("hello") == expected

    def test_with_salt(self):
        expected = hashlib.sha256(b"salt:hello").hexdigest()[:16]
        assert _hash_chunk_id("hello", salt="salt") == expected

    def test_deterministic(self):
        assert _hash_chunk_id("x") == _hash_chunk_id("x")

    def test_different_text_different_hash(self):
        assert _hash_chunk_id("a") != _hash_chunk_id("b")

    def test_different_salt_different_hash(self):
        assert _hash_chunk_id("x", salt="s1") != _hash_chunk_id("x", salt="s2")

    def test_unicode(self):
        h = _hash_chunk_id("你好世界")
        assert len(h) == 16


# ── CurationMixin 方法 ────────────────────────────────────────────


class TestChunkOwnerOk:
    @pytest.mark.asyncio
    async def test_owner_exists(self):
        store = _TestableStore()
        session = AsyncMock()
        mock_result = MagicMock()
        mock_result.scalar.return_value = 1
        session.execute = AsyncMock(return_value=mock_result)

        result = await store._chunk_owner_ok(session, "c1", "a1", "u1")
        assert result is True
        session.execute.assert_awaited_once()

    @pytest.mark.asyncio
    async def test_owner_not_exists(self):
        store = _TestableStore()
        session = AsyncMock()
        mock_result = MagicMock()
        mock_result.scalar.return_value = None
        session.execute = AsyncMock(return_value=mock_result)

        result = await store._chunk_owner_ok(session, "c1", "a1", "u1")
        assert result is False


class TestUpdateChunkText:
    @staticmethod
    def _session(target_exists=None):
        session = AsyncMock()
        owner_result = MagicMock()
        owner_result.scalar.return_value = 1
        collision_result = MagicMock()
        collision_result.scalar.return_value = target_exists
        update_result = MagicMock()
        update_result.scalar.return_value = None
        session.execute = AsyncMock(
            side_effect=[owner_result, collision_result, update_result, update_result]
        )
        session.commit = AsyncMock()
        return session

    @pytest.mark.asyncio
    async def test_found_returns_new_id_and_syncs_embed_model(self):
        store = _TestableStore()
        session = self._session(target_exists=None)

        with _patch_db(session):
            new_id = await store.update_chunk_text(
                "c1", "a1", "u1", "new text", [0.1, 0.2], "bge-m3"
            )

        assert new_id == _hash_chunk_id("new text", "a1")
        session.commit.assert_awaited_once()
        update_sql, update_params = session.execute.call_args_list[2].args
        sql_text = str(update_sql)
        assert "embed_model = :em" in sql_text
        assert "enabled = TRUE" not in sql_text
        assert update_params["em"] == "bge-m3"

    @pytest.mark.asyncio
    async def test_not_found_returns_none(self):
        store = _TestableStore()
        session = AsyncMock()
        owner_result = MagicMock()
        owner_result.scalar.return_value = None
        session.execute = AsyncMock(return_value=owner_result)

        with _patch_db(session):
            result = await store.update_chunk_text(
                "c1", "a1", "u1", "new text", [0.1], None
            )

        assert result is None

    @pytest.mark.asyncio
    async def test_embedding_format(self):
        store = _TestableStore()
        session = self._session(target_exists=None)

        with _patch_db(session):
            await store.update_chunk_text(
                "c1", "a1", "u1", "text", [1.0, 2.0, 3.0], "model"
            )

        update_call = session.execute.call_args_list[2]
        params = update_call.args[1]
        assert params["emb"] == "[1.0,2.0,3.0]"

    @pytest.mark.asyncio
    async def test_duplicate_text_merges_into_existing_chunk(self):
        store = _TestableStore()
        session = self._session(target_exists=1)

        with _patch_db(session):
            new_id = await store.update_chunk_text(
                "c1", "a1", "u1", "dup text", [0.5], "bge-m3"
            )

        assert new_id == _hash_chunk_id("dup text", "a1")
        session.commit.assert_awaited_once()
        calls = session.execute.call_args_list
        assert len(calls) == 4
        assert "UPDATE vector_chunks" in str(calls[2].args[0])
        assert "DELETE FROM vector_chunks" in str(calls[3].args[0])

    @pytest.mark.asyncio
    async def test_same_text_updates_in_place_without_collision_probe(self):
        store = _TestableStore()
        chunk_id = _hash_chunk_id("same", "a1")
        session = self._session(target_exists=None)

        with _patch_db(session):
            new_id = await store.update_chunk_text(
                chunk_id, "a1", "u1", "same", [0.1], "m"
            )

        assert new_id == chunk_id
        assert len(session.execute.call_args_list) == 2


class TestAddManualChunk:
    @pytest.mark.asyncio
    async def test_basic(self):
        store = _TestableStore()
        session = AsyncMock()
        session.execute = AsyncMock()
        session.commit = AsyncMock()

        with _patch_db(session):
            chunk_id = await store.add_manual_chunk(
                "a1", "u1", "hello", [0.1, 0.2], "bge-m3"
            )

        assert len(chunk_id) == 16
        session.commit.assert_awaited_once()
        insert_call = session.execute.call_args_list[0]
        params = insert_call[0][1]
        assert params["uid"] == "u1"
        assert params["aid"] == "a1"
        assert params["txt"] == "hello"
        assert params["em"] == "bge-m3"
        assert "embed_model" in str(insert_call.args[0])

    @pytest.mark.asyncio
    async def test_with_knowledge_item_name(self):
        store = _TestableStore()
        session = AsyncMock()
        session.execute = AsyncMock()
        session.commit = AsyncMock()

        with _patch_db(session):
            await store.add_manual_chunk(
                "a1", "u1", "text", [0.1], "m", knowledge_item_name="doc.pdf"
            )

        insert_call = session.execute.call_args_list[0]
        meta = json.loads(insert_call[0][1]["meta"])
        assert meta["knowledge_item_name"] == "doc.pdf"

    @pytest.mark.asyncio
    async def test_without_knowledge_item_name(self):
        store = _TestableStore()
        session = AsyncMock()
        session.execute = AsyncMock()
        session.commit = AsyncMock()

        with _patch_db(session):
            await store.add_manual_chunk(
                "a1", "u1", "text", [0.1], "m", knowledge_item_name=None
            )

        insert_call = session.execute.call_args_list[0]
        meta = json.loads(insert_call[0][1]["meta"])
        assert "knowledge_item_name" not in meta

    @pytest.mark.asyncio
    async def test_with_extra_metadata(self):
        store = _TestableStore()
        session = AsyncMock()
        session.execute = AsyncMock()
        session.commit = AsyncMock()

        with _patch_db(session):
            await store.add_manual_chunk(
                "a1", "u1", "text", [0.1], "m",
                extra_metadata={"qa": True, "question": "what?"},
            )

        insert_call = session.execute.call_args_list[0]
        meta = json.loads(insert_call[0][1]["meta"])
        assert meta["qa"] is True
        assert meta["question"] == "what?"

    @pytest.mark.asyncio
    async def test_metadata_manual_flag(self):
        store = _TestableStore()
        session = AsyncMock()
        session.execute = AsyncMock()
        session.commit = AsyncMock()

        with _patch_db(session):
            await store.add_manual_chunk(
                "a1", "u1", "text", [0.1], "m"
            )

        insert_call = session.execute.call_args_list[0]
        meta = json.loads(insert_call[0][1]["meta"])
        assert meta["manual"] is True

    @pytest.mark.asyncio
    async def test_session_id_format(self):
        store = _TestableStore()
        session = AsyncMock()
        session.execute = AsyncMock()
        session.commit = AsyncMock()

        with _patch_db(session):
            await store.add_manual_chunk(
                "a1", "u1", "text", [0.1], "m"
            )

        insert_call = session.execute.call_args_list[0]
        params = insert_call[0][1]
        assert params["sid"] == "knowledge_item:a1"


class TestSetChunkEnabled:
    @pytest.mark.asyncio
    async def test_enable(self):
        store = _TestableStore()
        session = AsyncMock()
        owner_result = MagicMock()
        owner_result.scalar.return_value = 1
        update_result = MagicMock()
        call_count = 0

        async def _execute(sql_or_text, params=None):
            nonlocal call_count
            call_count += 1
            if call_count == 1:
                return owner_result
            return update_result

        session.execute = AsyncMock(side_effect=_execute)
        session.commit = AsyncMock()

        with _patch_db(session):
            result = await store.set_chunk_enabled("c1", "a1", "u1", True)

        assert result is True
        session.commit.assert_awaited_once()

    @pytest.mark.asyncio
    async def test_disable(self):
        store = _TestableStore()
        session = AsyncMock()
        owner_result = MagicMock()
        owner_result.scalar.return_value = 1
        update_result = MagicMock()
        call_count = 0

        async def _execute(sql_or_text, params=None):
            nonlocal call_count
            call_count += 1
            if call_count == 1:
                return owner_result
            return update_result

        session.execute = AsyncMock(side_effect=_execute)
        session.commit = AsyncMock()

        with _patch_db(session):
            result = await store.set_chunk_enabled("c1", "a1", "u1", False)

        assert result is True

    @pytest.mark.asyncio
    async def test_not_found(self):
        store = _TestableStore()
        session = AsyncMock()
        owner_result = MagicMock()
        owner_result.scalar.return_value = None
        session.execute = AsyncMock(return_value=owner_result)

        with _patch_db(session):
            result = await store.set_chunk_enabled("c1", "a1", "u1", True)

        assert result is False


class TestDeleteChunk:
    @pytest.mark.asyncio
    async def test_found(self):
        store = _TestableStore()
        session = AsyncMock()
        owner_result = MagicMock()
        owner_result.scalar.return_value = 1
        delete_result = MagicMock()
        call_count = 0

        async def _execute(sql_or_text, params=None):
            nonlocal call_count
            call_count += 1
            if call_count == 1:
                return owner_result
            return delete_result

        session.execute = AsyncMock(side_effect=_execute)
        session.commit = AsyncMock()

        with _patch_db(session):
            result = await store.delete_chunk("c1", "a1", "u1")

        assert result is True
        session.commit.assert_awaited_once()

    @pytest.mark.asyncio
    async def test_not_found(self):
        store = _TestableStore()
        session = AsyncMock()
        owner_result = MagicMock()
        owner_result.scalar.return_value = None
        session.execute = AsyncMock(return_value=owner_result)

        with _patch_db(session):
            result = await store.delete_chunk("c1", "a1", "u1")

        assert result is False
