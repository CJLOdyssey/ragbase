"""SSE 流拆分器 —— 处理跨数据块的 <think> 标签状态机。"""


class ThinkTagSplitter:
    """面向在 <think> 标签内输出思维链的模型所提供的流式拆分器。

    某些提供商（例如 SiliconFlow 的 GLM-Z1）在 ``content`` 中以内联方式
    返回被 ``<think>...</think>`` 包裹的推理内容，而非通过
    ``reasoning_content``。该状态机跨 SSE 数据块累积这些标签，
    将标签内的文本路由到 "thinking"，其余文本路由到 "content"，
    以便前端单独渲染思维链。
    """

    __slots__ = ("_in_think", "_buffer")

    def __init__(self) -> None:
        self._in_think = False
        self._buffer: list[str] = []

    def feed(self, text: str) -> tuple[list[str], list[str]]:
        """处理一个 content 数据块；返回 (thinking_parts, content_parts)。"""
        thinking: list[str] = []
        content: list[str] = []
        rest = text
        while rest:
            tag = "</think>" if self._in_think else "<think>"
            idx = rest.find(tag)
            if idx < 0:
                if self._in_think:
                    self._buffer.append(rest)
                else:
                    content.append(rest)
                break
            head, tail = rest[:idx], rest[idx + len(tag):]
            if self._in_think:
                self._buffer.append(head)
                thinking.append("".join(self._buffer))
                self._buffer = []
                self._in_think = False
            else:
                if head:
                    content.append(head)
                self._in_think = True
            rest = tail
        return thinking, content

    def finish(self) -> tuple[str | None, str | None]:
        """清空残留的缓冲区。返回 (leftover_thinking, leftover_content)。"""
        leftover = "".join(self._buffer)
        self._buffer = []
        if leftover:
            if self._in_think:
                self._in_think = False
                return leftover, None
            return None, leftover
        return None, None


class ReasoningSplitter:
    """针对可能携带 <think> 标签的 ``reasoning_content`` 的流式拆分器。

    SiliconFlow 的 GLM-Z1 在 ``reasoning_content`` 中输出被 ``<think>``
    包裹的思维链 —— 该标签可能被切分到多个 SSE 数据块中
    （``'<th'`` + ``'ink'`` + ``'>'``），且结束标签常常完全省略。
    DeepSeek 原生的 ``reasoning_content`` 则完全不带标签。

    在两种模式下运行的状态机：
    - content 模式：有界等待完整组装出的 ``<think>`` 起始标签
      （应对跨块切分）；超过少量字符预算仍未等到时，将流视为
      无标签（DeepSeek）并立即输出。
    - thinking 模式：剥离完整组装出的 ``</think>`` 结束标签
      （应对跨块切分）并输出其之前的全部内容；剩余部分重新处理
      （可能开启新的 think 块）。
    """

    __slots__ = ("_pending", "_in_think")

    _OPEN_TAG = "<think>"
    _CLOSE_TAG = "</think>"
    # Bounded wait for the tag to assemble across chunks: <think> is 7 chars,
    # providers slice ~1-2 chars/chunk, so 16 chars covers the worst case
    # while keeping tag-less streams (DeepSeek) real-time.
    _TAG_WAIT_CHARS = 16

    def __init__(self) -> None:
        self._pending: list[str] = []
        self._in_think = False

    def feed(self, text: str) -> list[str]:
        """处理一个推理数据块；返回需要输出的 thinking 部分。"""
        out: list[str] = []
        rest = text
        while rest:
            rest = (
                self._feed_thinking(rest, out)
                if self._in_think
                else self._feed_content(rest, out)
            )
        return out

    def _feed_content(self, text: str, out: list[str]) -> str:
        """content 模式：等待起始标签，或直接流式输出无标签的输入。"""
        self._pending.append(text)
        joined = "".join(self._pending)
        idx = joined.find(self._OPEN_TAG)
        if idx < 0:
            if len(joined) >= self._TAG_WAIT_CHARS:
                flushed = "".join(self._pending)
                self._pending = []
                if flushed:
                    out.append(flushed)
            return ""
        # Opening tag assembled — drop everything before it (format noise such
        # as leading newlines) and switch to thinking mode. The trailing part
        # may also start with a chunk-boundary newline; strip it.
        tail = joined[idx + len(self._OPEN_TAG):].lstrip("\n")
        self._pending = []
        self._in_think = True
        return tail

    def _feed_thinking(self, text: str, out: list[str]) -> str:
        """thinking 模式：剥离结束标签（支持跨块），保留其余内容。"""
        self._pending.append(text)
        joined = "".join(self._pending)
        idx = joined.find(self._CLOSE_TAG)
        if idx < 0:
            # Not closed yet — emit everything but a trailing fragment that
            # could be a sliced closing tag.
            hold = len(self._CLOSE_TAG) - 1
            if len(joined) > hold:
                emit, keep = joined[:-hold], joined[-hold:]
                self._pending = [keep]
                if emit:
                    out.append(emit)
            return ""
        before = joined[:idx]
        self._pending = []
        self._in_think = False
        if before:
            out.append(before)
        return joined[idx + len(self._CLOSE_TAG):]

    def finish(self) -> str | None:
        """清空缓冲区中剩余的所有 thinking 文本。"""
        leftover = "".join(self._pending)
        self._pending = []
        self._in_think = False
        return leftover or None
