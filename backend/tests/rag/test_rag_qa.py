"""问答对提取（rag/rag_qa.py）单元测试：解析与回写，不触网。"""

import json

import pytest
from rag.rag_chunking import Chunk
from rag.rag_qa import apply_qa_pairs, build_qa_prompt, parse_qa_response

pytestmark = pytest.mark.unit


class TestParseQaResponse:
    def test_parses_json_array(self):
        raw = json.dumps(
            [
                {"question": "支持哪些部署方式？", "answer": "Docker 与裸机。"},
                {"question": "如何备份？", "answer": "导出 pg_dump。"},
            ]
        )
        pairs = parse_qa_response(raw, 2)
        assert pairs[0][0] == "支持哪些部署方式？"
        assert pairs[1][1] == "导出 pg_dump。"

    def test_strips_markdown_fence(self):
        raw = '```json\n[{"question": "q", "answer": "a"}]\n```'
        assert parse_qa_response(raw, 1) == [("q", "a")]

    def test_pads_missing_entries(self):
        pairs = parse_qa_response(json.dumps([{"question": "q", "answer": "a"}]), 3)
        assert len(pairs) == 3
        assert pairs[1] == ("", "")

    def test_invalid_json_yields_empty_pairs(self):
        assert parse_qa_response("not json at all", 2) == [("", ""), ("", "")]

    def test_non_dict_items_are_skipped(self):
        assert parse_qa_response(json.dumps(["oops"]), 1) == [("", "")]

    def test_truncates_overlong_answer(self):
        raw = json.dumps([{"question": "q" * 900, "answer": "a" * 5000}])
        question, answer = parse_qa_response(raw, 1)[0]
        assert len(question) == 500
        assert len(answer) == 2000


class TestBuildQaPrompt:
    def test_includes_all_chunks_and_count(self):
        prompt = build_qa_prompt(["块一", "块二"])
        assert "块一" in prompt and "块二" in prompt
        assert "共 2 组" in prompt


def _chunk(text: str) -> Chunk:
    return Chunk(id="id", text=text, session_id="s", run_id=None, metadata={})


class TestApplyQaPairs:
    def test_rewrites_text_and_keeps_original(self):
        chunks = [_chunk("原始段落内容")]
        applied = apply_qa_pairs(chunks, [("问题？", "答案。")])
        assert applied == 1
        assert chunks[0].text == "Q: 问题？\nA: 答案。"
        assert chunks[0].metadata["original_text"] == "原始段落内容"

    def test_empty_pair_keeps_raw_chunk(self):
        chunks = [_chunk("原始内容")]
        applied = apply_qa_pairs(chunks, [("", "")])
        assert applied == 0
        assert chunks[0].text == "原始内容"
        assert "original_text" not in chunks[0].metadata

    def test_partial_pairs(self):
        chunks = [_chunk("a"), _chunk("b")]
        applied = apply_qa_pairs(chunks, [("q1", "a1"), ("", "")])
        assert applied == 1
        assert chunks[1].text == "b"

    def test_shorter_pair_list_is_tolerated(self):
        chunks = [_chunk("a"), _chunk("b")]
        apply_qa_pairs(chunks, [("q1", "a1")])
        assert chunks[1].text == "b"
