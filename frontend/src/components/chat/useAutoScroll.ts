import { useEffect, useMemo, useRef } from 'react';
import type { VirtuosoHandle } from 'react-virtuoso';

function scrollVirtuosoToBottom(
  ref: React.RefObject<VirtuosoHandle | null>,
  scrollerRef: React.RefObject<HTMLElement | null>,
) {
  ref.current?.scrollToIndex({
    index: Infinity,
    align: 'end',
    behavior: 'auto',
  });
  // 只操作消息区自己的滚动容器：文档级查询会先命中侧栏的会话列表
  const el = scrollerRef.current;
  if (el) el.scrollTop = el.scrollHeight;
}

/**
 * 自动跟随滚动：消息变化时滚动到底部，用户向上滚动时暂停，
 * 用户滚回底部时恢复。
 */
export function useAutoScroll(
  virtuosoRef: React.RefObject<VirtuosoHandle | null>,
  scrollerRef: React.RefObject<HTMLElement | null>,
  displayMessages: readonly { thinking?: string; content?: string }[],
  activeConvId: string | null,
) {
  const lastMsgLen = displayMessages.length;
  const lastMsgStream = useMemo(() => {
    const m = displayMessages[displayMessages.length - 1];
    if (!m) return '';
    return `${m.thinking ?? ''}|${m.content ?? ''}`;
  }, [displayMessages]);
  const followBottomRef = useRef(true);

  useEffect(() => {
    followBottomRef.current = true;
  }, [activeConvId]);

  useEffect(() => {
    if (!followBottomRef.current) return;
    if (displayMessages.length === 0) return;
    scrollVirtuosoToBottom(virtuosoRef, scrollerRef);
    // 第一次滚完后 Virtuoso 可能还在计算高度，50ms 后再兜底一次
    const t = setTimeout(
      () => scrollVirtuosoToBottom(virtuosoRef, scrollerRef),
      50,
    );
    return () => clearTimeout(t);
  }, [
    lastMsgLen,
    lastMsgStream,
    virtuosoRef,
    scrollerRef,
    displayMessages.length,
  ]);
}
