"""分块判断必须用词数，且分块总数要有上限。

改前用字符数判断「是否需要切」，代码块这类字符多、词少的段落被判为
超长，走词窗口分支时 `" ".join(words)` 会把换行压平；同时没有块数上限。
"""

from unittest.mock import patch

import rag.rag_chunking as chunking
from rag.rag_chunking import hierarchical_chunk, semantic_chunk


def _code_section() -> str:
    lines = [f'    print("第{i}行")' for i in range(30)]
    return "```python\n" + "\n".join(lines) + "\n```"


def _big_doc(sections: int) -> str:
    body = " ".join(["部署前需要准备数据库缓存与对象存储"] * 20)
    return "\n\n".join(f"## 第{i}节\n{body}" for i in range(sections))


def test_code_block_keeps_newlines():
    text = _code_section()
    assert len(text) > 512 and len(text.split()) < 512

    chunks = semantic_chunk(text, session_id="s", chunk_size=512, overlap=64)

    assert len(chunks) == 1
    assert chunks[0].text == text
    assert "\n" in chunks[0].text


def test_default_limit_does_not_truncate_normal_docs():
    chunks = semantic_chunk(_big_doc(1200), session_id="s")
    assert len(chunks) == 1200


def test_max_chunks_truncates_and_warns():
    with patch.object(chunking.logger, "warning") as warn:
        chunks = semantic_chunk(_big_doc(1200), session_id="s", max_chunks=500)

    assert len(chunks) == 500
    warn.assert_called_once()
    assert warn.call_args[0][1:] == (500, 700, 1200)


def test_hierarchical_shares_limit():
    with patch.object(chunking.logger, "warning") as warn:
        chunks = hierarchical_chunk(_big_doc(300), session_id="s", max_chunks=120)

    assert len(chunks) == 120
    warn.assert_called_once()
    assert warn.call_args[0][1:] == (120, 180, 300)


def test_chinese_without_spaces_uses_char_unit_when_requested():
    """中文无空格文本：默认词口径整段成块，char 口径按字符切分。"""
    text = "星河计划负责人是李明联系方式liming@example.org" * 30

    default_chunks = semantic_chunk(text, session_id="s", chunk_size=100, overlap=10)
    assert len(default_chunks) == 1  # 无空格 → 1 个“词”

    char_chunks = semantic_chunk(
        text, session_id="s", chunk_size=100, overlap=10, unit="char"
    )
    assert len(char_chunks) > 1
    assert all(len(c.text) <= 100 for c in char_chunks)
    assert all(c.text in text for c in char_chunks)  # 子串可复现


def test_hierarchical_char_unit_and_invalid_unit():
    text = "中文无空格内容" * 50
    chunks = hierarchical_chunk(
        text, session_id="s", child_size=80, child_overlap=8, unit="char"
    )
    assert len(chunks) > 1
    assert all(c.text in text for c in chunks)

    try:
        semantic_chunk(text, session_id="s", unit="token")
    except ValueError:
        pass
    else:
        raise AssertionError("unit='token' 应抛 ValueError")


def test_force_chunk_nested_sections_respects_max_chunks():
    """单个章节内的多个子标题也必须受 max_chunks 总量上限约束。"""
    text = "## 大章节\n" + "\n\n".join(
        f"### 子节{i}\n" + " ".join(["部署说明内容"] * 10) for i in range(20)
    )
    with patch.object(chunking.logger, "warning") as warn:
        chunks = semantic_chunk(
            text, session_id="s", chunk_size=5, overlap=0, max_chunks=5,
        )
    assert len(chunks) == 5
    assert warn.called
