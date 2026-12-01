"""contextual 前缀生成必须分批，且失败要可见。

改前把全部分块塞进一个提示词，分块一多就超窗；异常时整批返回空串，
日志只有一行 exception，前缀覆盖率悄悄掉到 0 也没人知道。
"""

import threading
import time
from unittest.mock import patch

import pytest
import rag.rag_contextual as contextual


@pytest.mark.asyncio
async def test_prefixes_requested_in_batches():
    calls: list[int] = []

    def fake_request(prompt, api_key, model, base_url, expected):  # noqa: ANN001
        calls.append(expected)
        return [f"前缀{expected}"] * expected

    texts = [f"第{i}块" for i in range(45)]
    with patch.object(contextual, "_CONTEXT_BATCH_SIZE", 20), patch.object(
        contextual, "_request_prefixes", side_effect=fake_request
    ):
        prefixes = await contextual.generate_context_prefixes(
            document_text="文档", chunk_texts=texts, api_key="k", model="m"
        )

    # 批次现在有界并发，完成顺序不保证；只核对每批的块数集合
    assert sorted(calls) == [5, 20, 20]
    assert len(prefixes) == 45
    assert all(prefixes)


@pytest.mark.asyncio
async def test_batches_run_with_bounded_concurrency_and_keep_order():
    """批次并发但受信号量上限约束，输出顺序仍与输入分块一致。"""
    lock = threading.Lock()
    active = 0
    peak = 0

    def fake_prompt(document_text, chunks):  # noqa: ANN001
        return f"batch:{chunks[0]}"

    def slow_request(prompt, api_key, model, base_url, expected):  # noqa: ANN001
        nonlocal active, peak
        with lock:
            active += 1
            peak = max(peak, active)
        time.sleep(0.05)
        with lock:
            active -= 1
        return [prompt] * expected

    texts = [f"第{i}块" for i in range(60)]
    with (
        patch.object(contextual, "_CONTEXT_BATCH_SIZE", 20),
        patch.object(contextual, "_CONTEXT_MAX_PARALLEL_BATCHES", 2),
        patch.object(contextual, "build_context_prefix_prompt", side_effect=fake_prompt),
        patch.object(contextual, "_request_prefixes", side_effect=slow_request),
    ):
        prefixes = await contextual.generate_context_prefixes(
            document_text="文档", chunk_texts=texts, api_key="k", model="m"
        )

    assert peak == 2
    assert len(prefixes) == 60
    assert prefixes[0] == "batch:第0块"
    assert prefixes[20] == "batch:第20块"
    assert prefixes[40] == "batch:第40块"


@pytest.mark.asyncio
async def test_failed_batch_keeps_others_and_logs():
    def flaky(prompt, api_key, model, base_url, expected):  # noqa: ANN001
        if "第20块" in prompt:
            raise RuntimeError("upstream 500")
        return ["前缀"] * expected

    texts = [f"第{i}块" for i in range(45)]
    with patch.object(contextual, "_CONTEXT_BATCH_SIZE", 20), patch.object(
        contextual, "_request_prefixes", side_effect=flaky
    ), patch.object(contextual.logger, "warning") as warn:
        prefixes = await contextual.generate_context_prefixes(
            document_text="文档", chunk_texts=texts, api_key="k", model="m"
        )

    assert len(prefixes) == 45
    assert prefixes[0] == "前缀"
    assert prefixes[20] == ""  # 失败批次留空
    assert prefixes[44] == "前缀"
    warn.assert_called_once()
    # 日志参数：(格式串, 失败批数, 总批数)
    assert warn.call_args[0][1:] == (1, 3)
