"""Golden set 完整性检查——不调用 LLM，不访问数据库。

防止评测基线漂移：每个 expected_snippet 都必须是所声明语料的
逐字子串，从而保证 recall@k 具有确定性。
"""

import json
from pathlib import Path

EVAL_DIR = Path(__file__).resolve().parent
GOLDEN = EVAL_DIR / "golden_qa.json"
# 评测语料规范（golden set 与召回评测共用的唯一来源）。
CORPUS = EVAL_DIR / "corpus" / "SPEC.md"


def _load_golden() -> dict:
    return json.loads(GOLDEN.read_text(encoding="utf-8"))


class TestGoldenSet:
    def test_minimum_size(self):
        cases = _load_golden()["cases"]
        assert len(cases) >= _load_golden()["meta"]["minimum"]

    def test_fields_valid(self):
        for case in _load_golden()["cases"]:
            assert case["query"].strip(), f"empty query: {case}"
            assert case["expected_snippets"], f"no snippets: {case['query']}"
            assert all(s.strip() for s in case["expected_snippets"])
            assert case["category"] in ("lexical", "semantic")

    def test_snippets_exist_in_corpus(self):
        """片段必须与语料逐字匹配——保证 recall 具有确定性。"""
        corpus = CORPUS.read_text(encoding="utf-8")
        for case in _load_golden()["cases"]:
            for snippet in case["expected_snippets"]:
                assert snippet in corpus, (
                    f"snippet not in {CORPUS.name}: {snippet!r} (query: {case['query']})"
                )

    def test_no_duplicate_queries(self):
        queries = [c["query"] for c in _load_golden()["cases"]]
        assert len(queries) == len(set(queries))

    def test_both_categories_represented(self):
        cats = {c["category"] for c in _load_golden()["cases"]}
        assert cats == {"lexical", "semantic"}

    def test_reference_answers_present(self):
        """RAGAS context_recall 需要参考答案；对该子集做校验。"""
        cases = _load_golden()["cases"]
        with_ref = [c for c in cases if c.get("expected_answer")]
        assert len(with_ref) >= _load_golden()["meta"]["reference_cases"]
        assert all(c["expected_answer"].strip() for c in with_ref)

    def test_negative_minimum_coverage(self):
        """精确率门槛需要足够多的负例才有意义。"""
        cases = _load_golden()["cases"]
        with_neg = [c for c in cases if c.get("negative_snippets")]
        assert len(with_neg) >= _load_golden()["meta"]["negative_minimum"]
        assert all(
            isinstance(c["negative_snippets"], list) and c["negative_snippets"]
            for c in with_neg
        )

    def test_negative_snippets_in_corpus(self):
        """负例必须是语料逐字内容——否则门槛形同虚设。"""
        corpus = CORPUS.read_text(encoding="utf-8")
        for case in _load_golden()["cases"]:
            for snippet in case.get("negative_snippets") or []:
                assert snippet in corpus, (
                    f"negative snippet not in {CORPUS.name}: {snippet!r} "
                    f"(query: {case['query']})"
                )

    def test_negative_not_overlapping_positive(self):
        """同一查询的片段不能既是期望命中又是禁止命中。"""
        for case in _load_golden()["cases"]:
            pos = set(case["expected_snippets"])
            for snippet in case.get("negative_snippets") or []:
                assert snippet not in pos, (
                    f"snippet both expected and negative: {snippet!r} "
                    f"(query: {case['query']})"
                )
