"""backend/graph/graph.py 中 SingleAgentGraph 节点路径的测试。

通过 mock LLM 和流式层演练 agent / no-rag-hits 分支，不发起真实 HTTP 调用。
"""

from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from graph.graph import SingleAgentGraph
from langchain_core.messages import HumanMessage, SystemMessage
from langgraph.checkpoint.memory import MemorySaver


@pytest.fixture
def graph() -> SingleAgentGraph:
    """创建一个使用 MemorySaver 和 mock ChatOpenAI 的 SingleAgentGraph。"""
    with patch("graph.graph.ChatOpenAI") as MockLLM:
        MockLLM.return_value = MagicMock()
        g = SingleAgentGraph(
            model="test-model",
            api_key="test-key",
            base_url="http://localhost:9999",
            checkpointer=MemorySaver(),
        )
    return g


class TestNoRagHitsRefusal:
    """R1：零检索命中时注入确定性的拒答引导。"""

    @pytest.mark.asyncio
    async def test_injects_refusal_guidance_when_no_rag_hits(self, graph: SingleAgentGraph):
        from graph.helpers import NO_RAG_HITS_PROMPT

        with patch.object(graph, "_raw_llm_stream", new_callable=AsyncMock) as mock_llm:
            mock_llm.return_value = ("回答", "", [])
            await graph._agent_node(
                {
                    "messages": [HumanMessage(content="知识库问题")],
                    "system_prompt": "",
                    "session_context": "",
                    "no_rag_hits": True,
                }
            )

        sent = mock_llm.call_args[0][0]
        assert any(isinstance(m, SystemMessage) and m.content == NO_RAG_HITS_PROMPT for m in sent)

    @pytest.mark.asyncio
    async def test_no_refusal_guidance_when_hits_exist(self, graph: SingleAgentGraph):
        """反例：有检索结果绝不注入拒答指引（防 answer_relevancy 0.253 回归）。"""
        from graph.helpers import NO_RAG_HITS_PROMPT

        with patch.object(graph, "_raw_llm_stream", new_callable=AsyncMock) as mock_llm:
            mock_llm.return_value = ("回答", "", [])
            await graph._agent_node(
                {
                    "messages": [HumanMessage(content="知识库问题")],
                    "system_prompt": "",
                    "session_context": "",
                    "no_rag_hits": False,
                }
            )

        sent = mock_llm.call_args[0][0]
        assert not any(isinstance(m, SystemMessage) and m.content == NO_RAG_HITS_PROMPT for m in sent)
