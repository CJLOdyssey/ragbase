"""知识库路由测试。"""

import pytest

pytestmark = pytest.mark.unit

from repository.knowledge_bases import (
    assign_knowledge_item_to_kb,
    change_indexing_config,
    create_kb,
    delete_kb,
    get_kb,
    list_kbs,
    update_kb,
)
from repository.knowledge_items import create_knowledge_item, get_knowledge_item, set_knowledge_item_index_result


class TestKnowledgeBaseRepository:
    async def test_create_kb(self):
        """应能创建知识库。"""
        kb = await create_kb(
            user_id="test_user",
            name="测试知识库",
            description="这是一个测试知识库",
        )

        assert kb.id is not None
        assert kb.user_id == "test_user"
        assert kb.name == "测试知识库"
        assert kb.description == "这是一个测试知识库"

    async def test_create_kb_with_embed_model(self):
        """应能持久化绑定的 embedding 模型。"""
        kb = await create_kb(
            user_id="test_user",
            name="测试知识库",
            description="",
            embed_model="bge-m3",
        )

        retrieved = await get_kb(kb.id, "test_user")
        assert retrieved is not None
        assert retrieved.embed_model == "bge-m3"

    async def test_get_kb(self):
        """应能按 id 获取知识库。"""
        kb = await create_kb(
            user_id="test_user",
            name="测试知识库",
            description="描述",
        )

        retrieved = await get_kb(kb.id, "test_user")
        assert retrieved is not None
        assert retrieved.id == kb.id
        assert retrieved.name == "测试知识库"

    async def test_get_kb_wrong_user(self):
        """用户不匹配时应返回 None。"""
        kb = await create_kb(
            user_id="test_user",
            name="测试知识库",
            description="描述",
        )

        retrieved = await get_kb(kb.id, "wrong_user")
        assert retrieved is None

    async def test_list_kbs(self):
        """应能列出用户的知识库。"""
        await create_kb(user_id="test_user", name="知识库1", description="")
        await create_kb(user_id="test_user", name="知识库2", description="")
        await create_kb(user_id="other_user", name="其他知识库", description="")

        kbs = await list_kbs("test_user")
        assert len(kbs) == 2
        assert all(kb.user_id == "test_user" for kb in kbs)

    async def test_update_kb(self):
        """应能更新知识库。"""
        kb = await create_kb(
            user_id="test_user",
            name="原始名称",
            description="原始描述",
        )

        updated = await update_kb(
            kb.id,
            "test_user",
            name="新名称",
            description="新描述",
        )

        assert updated is not None
        assert updated.name == "新名称"
        assert updated.description == "新描述"

    async def test_update_kb_partial(self):
        """应只更新提供的字段。"""
        kb = await create_kb(
            user_id="test_user",
            name="原始名称",
            description="原始描述",
        )

        updated = await update_kb(kb.id, "test_user", name="新名称")

        assert updated is not None
        assert updated.name == "新名称"
        assert updated.description == "原始描述"

    async def test_delete_kb(self):
        """应删除知识库。"""
        kb = await create_kb(
            user_id="test_user",
            name="测试知识库",
            description="描述",
        )

        result = await delete_kb(kb.id, "test_user")
        assert result is True

        retrieved = await get_kb(kb.id, "test_user")
        assert retrieved is None

    async def test_delete_kb_wrong_user(self):
        """用户不匹配时应返回 False。"""
        kb = await create_kb(
            user_id="test_user",
            name="测试知识库",
            description="描述",
        )

        result = await delete_kb(kb.id, "wrong_user")
        assert result is False

        # Should still exist
        retrieved = await get_kb(kb.id, "test_user")
        assert retrieved is not None


class TestChangeEmbedModel:
    async def test_rebind_resets_indexed_knowledge_items(self):
        """模型变更应重置知识库已索引的知识条目并上报。"""
        kb = await create_kb(
            user_id="test_user", name="库", description="", embed_model="bge-m3"
        )
        kept = await create_knowledge_item(
            user_id="test_user",
            name="a.pdf",
            knowledge_item_type="document",
            size_bytes=1,
            storage_path="/tmp/a.pdf",
        )
        other = await create_knowledge_item(
            user_id="test_user",
            name="b.pdf",
            knowledge_item_type="document",
            size_bytes=1,
            storage_path="/tmp/b.pdf",
        )
        for knowledge_item in (kept, other):
            await set_knowledge_item_index_result(knowledge_item.id, True, None)
        await assign_knowledge_item_to_kb(kept.id, kb.id, "test_user")

        updated, affected = await change_indexing_config(
            kb.id, "test_user", embed_model="text-embedding-v3"
        )

        assert updated is not None
        assert updated.embed_model == "text-embedding-v3"
        assert affected == [kept.id]
        refreshed = await get_knowledge_item(kept.id)
        assert refreshed is not None and refreshed.indexed is False
        untouched = await get_knowledge_item(other.id)
        assert untouched is not None and untouched.indexed is True

    async def test_same_model_is_noop(self):
        """重新绑定到相同模型不得使知识条目失效。"""
        kb = await create_kb(
            user_id="test_user", name="库", description="", embed_model="bge-m3"
        )
        knowledge_item = await create_knowledge_item(
            user_id="test_user",
            name="a.pdf",
            knowledge_item_type="document",
            size_bytes=1,
            storage_path="/tmp/a.pdf",
        )
        await set_knowledge_item_index_result(knowledge_item.id, True, None)
        await assign_knowledge_item_to_kb(knowledge_item.id, kb.id, "test_user")

        updated, affected = await change_indexing_config(kb.id, "test_user", embed_model="bge-m3")

        assert updated is not None
        assert affected == []
        refreshed = await get_knowledge_item(knowledge_item.id)
        assert refreshed is not None and refreshed.indexed is True

    async def test_wrong_user_returns_none(self):
        kb = await create_kb(
            user_id="test_user", name="库", description="", embed_model="bge-m3"
        )
        updated, affected = await change_indexing_config(
            kb.id, "wrong_user", embed_model="text-embedding-v3"
        )
        assert updated is None
        assert affected == []


class TestChangeIndexingConfig:
    async def test_parser_config_change_invalidates_knowledge_items(self):
        """分块参数变更必须像模型变更一样重置已索引知识条目。"""
        kb = await create_kb(
            user_id="test_user",
            name="库",
            description="",
            embed_model="bge-m3",
            parser_config={"chunk_size": 512, "overlap": 64},
        )
        knowledge_item = await create_knowledge_item(
            user_id="test_user",
            name="a.pdf",
            knowledge_item_type="document",
            size_bytes=1,
            storage_path="/tmp/a.pdf",
        )
        await set_knowledge_item_index_result(knowledge_item.id, True, None)
        await assign_knowledge_item_to_kb(knowledge_item.id, kb.id, "test_user")

        updated, affected = await change_indexing_config(
            kb.id,
            "test_user",
            parser_config={"chunk_size": 256, "overlap": 32},
        )

        assert updated is not None
        assert updated.parser_config == {"chunk_size": 256, "overlap": 32}
        assert affected == [knowledge_item.id]
        refreshed = await get_knowledge_item(knowledge_item.id)
        assert refreshed is not None and refreshed.indexed is False
        assert refreshed.index_status == "pending"
        # 知识库级配置变更后清空条目先前快照，确保展示/重建/重试统一用新配置。
        assert refreshed.parse_config is None


    async def test_parser_change_clears_item_snapshot_and_marks_pending(self):
        """已有条目快照不得屏蔽知识库级解析变更，且条目必须回到待索引。"""
        from repository.knowledge_items import set_knowledge_item_parse_config

        kb = await create_kb(
            user_id="test_user",
            name="库",
            description="",
            embed_model="bge-m3",
            parser_config={"chunk_size": 512, "overlap": 64},
        )
        knowledge_item = await create_knowledge_item(
            user_id="test_user",
            name="a.pdf",
            knowledge_item_type="document",
            size_bytes=1,
            storage_path="/tmp/a.pdf",
            knowledge_base_id=kb.id,
        )
        await set_knowledge_item_index_result(knowledge_item.id, True, None)
        await set_knowledge_item_parse_config(
            knowledge_item.id, "test_user", {"chunk_size": 300}
        )

        _updated, affected = await change_indexing_config(
            kb.id, "test_user", parser_config={"chunk_size": 256}
        )

        assert affected == [knowledge_item.id]
        refreshed = await get_knowledge_item(knowledge_item.id)
        assert refreshed is not None
        assert refreshed.indexed is False
        assert refreshed.index_status == "pending"
        assert refreshed.parse_config is None

    async def test_partial_parser_config_update_merges_existing_fields(self):
        """只更新部分字段时，既有模型/头像/增强解析配置不能被覆盖丢失。"""
        kb = await create_kb(
            user_id="test_user",
            name="库",
            description="",
            embed_model="bge-m3",
            parser_config={
                "chunk_size": 512,
                "overlap": 64,
                "text_model": "gpt-4o-mini",
                "avatar": "📚",
                "pdf_enhanced_parsing": True,
            },
        )

        updated, _affected = await change_indexing_config(
            kb.id, "test_user", parser_config={"chunk_size": 256}
        )

        assert updated is not None
        cfg = updated.parser_config
        assert cfg["chunk_size"] == 256
        assert cfg["overlap"] == 64
        assert cfg["text_model"] == "gpt-4o-mini"
        assert cfg["avatar"] == "📚"
        assert cfg["pdf_enhanced_parsing"] is True

    async def test_text_model_change_does_not_invalidate_vectors(self):
        """文本理解模型/头像只影响展示或后续解析，不应清空已有向量。"""
        kb = await create_kb(
            user_id="test_user",
            name="库",
            description="",
            embed_model="bge-m3",
            parser_config={"chunk_size": 512, "overlap": 64},
        )
        knowledge_item = await create_knowledge_item(
            user_id="test_user",
            name="a.pdf",
            knowledge_item_type="document",
            size_bytes=1,
            storage_path="/tmp/a.pdf",
        )
        await set_knowledge_item_index_result(knowledge_item.id, True, None)
        await assign_knowledge_item_to_kb(knowledge_item.id, kb.id, "test_user")

        updated, affected = await change_indexing_config(
            kb.id,
            "test_user",
            parser_config={
                "chunk_size": 512,
                "overlap": 64,
                "text_model": "gpt-4o-mini",
                "avatar": "📚",
            },
        )

        assert updated is not None
        assert updated.parser_config["text_model"] == "gpt-4o-mini"
        assert updated.parser_config["avatar"] == "📚"
        assert affected == []
        refreshed = await get_knowledge_item(knowledge_item.id)
        assert refreshed is not None and refreshed.indexed is True

    async def test_same_parser_config_is_noop(self):
        cfg = {"chunk_size": 512, "overlap": 64}
        kb = await create_kb(
            user_id="test_user", name="库", description="", embed_model="bge-m3",
            parser_config=cfg,
        )
        knowledge_item = await create_knowledge_item(
            user_id="test_user",
            name="a.pdf",
            knowledge_item_type="document",
            size_bytes=1,
            storage_path="/tmp/a.pdf",
        )
        await set_knowledge_item_index_result(knowledge_item.id, True, None)
        await assign_knowledge_item_to_kb(knowledge_item.id, kb.id, "test_user")

        updated, affected = await change_indexing_config(
            kb.id, "test_user", parser_config=dict(cfg)
        )
        assert updated is not None and affected == []

    async def test_wizard_defaults_do_not_invalidate_existing_kb(self):
        """旧库没有向导四键：写入默认值不得被误判成参数变更。

        否则用户第一次在导入向导里保存设置，就会把整库向量清空重建。
        """
        kb = await create_kb(
            user_id="test_user",
            name="旧库",
            description="",
            embed_model="bge-m3",
            parser_config={"chunk_size": 512, "overlap": 64},
        )
        knowledge_item = await create_knowledge_item(
            user_id="test_user",
            name="a.pdf",
            knowledge_item_type="document",
            size_bytes=1,
            storage_path="/tmp/a.pdf",
        )
        await set_knowledge_item_index_result(knowledge_item.id, True, None)
        await assign_knowledge_item_to_kb(knowledge_item.id, kb.id, "test_user")

        _updated, affected = await change_indexing_config(
            kb.id,
            "test_user",
            parser_config={
                "chunk_size": 512,
                "overlap": 64,
                "pdf_enhanced_parsing": False,
                "processing_mode": "chunk",
                "chunk_condition": "length",
                "chunk_length_threshold": 1000,
            },
        )
        assert affected == []

    async def test_processing_mode_change_invalidates(self):
        """处理方式（分块 / 问答对）改变分块文本，必须重建向量。"""
        kb = await create_kb(
            user_id="test_user",
            name="库",
            description="",
            embed_model="bge-m3",
            parser_config={"chunk_size": 512, "overlap": 64, "processing_mode": "chunk"},
        )
        knowledge_item = await create_knowledge_item(
            user_id="test_user",
            name="a.pdf",
            knowledge_item_type="document",
            size_bytes=1,
            storage_path="/tmp/a.pdf",
        )
        await set_knowledge_item_index_result(knowledge_item.id, True, None)
        await assign_knowledge_item_to_kb(knowledge_item.id, kb.id, "test_user")

        _updated, affected = await change_indexing_config(
            kb.id,
            "test_user",
            parser_config={
                "chunk_size": 512,
                "overlap": 64,
                "processing_mode": "qa",
            },
        )
        assert affected == [knowledge_item.id]


class TestAssignKnowledgeItemsBatch:
    """assign_knowledge_items_to_kb_batch — 单事务批量归属，逐项校验归属权。"""

    async def test_assigns_all_owned_knowledge_items(self):
        from repository.knowledge_bases import assign_knowledge_items_to_kb_batch

        kb = await create_kb(
            user_id="test_user", name="批量库", description="", embed_model="bge-m3"
        )
        ids = []
        for i in range(3):
            a = await create_knowledge_item(
                user_id="test_user",
                name=f"b{i}.pdf",
                knowledge_item_type="document",
                size_bytes=1,
                storage_path=f"/tmp/b{i}.pdf",
            )
            ids.append(a.id)

        result = await assign_knowledge_items_to_kb_batch(ids, kb.id, "test_user")
        assert result["assigned"] == ids
        assert result["skipped"] == []
        for aid in ids:
            refreshed = await get_knowledge_item(aid)
            assert refreshed is not None
            assert refreshed.knowledge_base_id == kb.id

    async def test_skips_missing_and_foreign(self):
        from repository.knowledge_bases import assign_knowledge_items_to_kb_batch

        kb = await create_kb(
            user_id="test_user", name="批量库2", description="", embed_model="bge-m3"
        )
        mine = await create_knowledge_item(
            user_id="test_user",
            name="mine.pdf",
            knowledge_item_type="document",
            size_bytes=1,
            storage_path="/tmp/mine.pdf",
        )
        foreign = await create_knowledge_item(
            user_id="other_user",
            name="foreign.pdf",
            knowledge_item_type="document",
            size_bytes=1,
            storage_path="/tmp/foreign.pdf",
        )

        result = await assign_knowledge_items_to_kb_batch(
            [mine.id, foreign.id, "no-such-id"], kb.id, "test_user"
        )
        assert result["assigned"] == [mine.id]
        assert set(result["skipped"]) == {foreign.id, "no-such-id"}

    async def test_unknown_kb_raises_lookup_error(self):
        import pytest as _pytest
        from repository.knowledge_bases import assign_knowledge_items_to_kb_batch

        with _pytest.raises(LookupError):
            await assign_knowledge_items_to_kb_batch(["a-1"], "no-such-kb", "test_user")
