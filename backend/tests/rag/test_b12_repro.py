"""B12 复现：contextual 前缀生成必须分批，且失败要可见。

改前把全部分块塞进一个提示词，分块一多就超窗；异常时整批返回空串，
日志只有一行 exception，前缀覆盖率悄悄掉到 0 也没人知道。
"""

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

    assert calls == [20, 20, 5]
    assert len(prefixes) == 45
    assert all(prefixes)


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
