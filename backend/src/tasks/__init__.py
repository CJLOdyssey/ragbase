"""tasks 包的门面重新导出。

services/run_service 通过该接口使用各流水线
（``from tasks import _run_agent_pipeline``），使服务层依赖于
单个稳定的入口模块，而非每个任务文件的内部实现。
"""
from tasks.agent_pipeline import _run_agent_pipeline
from tasks.complete_pipeline import _complete_pipeline
from tasks.pipeline_utils import (
    _build_session_context,
    _get_rag_context,
    _parse_json_field,
    _report_run_error,
    _run_async,
    _save_output_memories,
    _try_mock_fallback,
)
from tasks.registry import complete_agent, run_agent

__all__ = [
    "_run_agent_pipeline",
    "_complete_pipeline",
    "_build_session_context",
    "_get_rag_context",
    "_parse_json_field",
    "_report_run_error",
    "_run_async",
    "_save_output_memories",
    "_try_mock_fallback",
    "complete_agent",
    "run_agent",
]
