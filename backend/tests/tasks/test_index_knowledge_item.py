

from rag.rag_embedding import EMBEDDING_DIM
from tasks.index_knowledge_item import _short_error


class TestShortError:
    def test_keeps_first_line_and_truncates(self):

        message = _short_error(RuntimeError("第一行错误\n第二行堆栈"))
        assert message == "第一行错误"
        long = _short_error(RuntimeError("x" * 500))
        assert len(long) == 300

    def test_embedding_dimension_mismatch_gets_friendly_message(self):
        from tasks.index_knowledge_item import _short_error

        message = _short_error(
            RuntimeError("(sqlalchemy...) expected 4096 dimensions, not 1024")
        )
        assert str(EMBEDDING_DIM) in message and "嵌入模型" in message
