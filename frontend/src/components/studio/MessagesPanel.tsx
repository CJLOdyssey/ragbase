import { MutableRefObject, RefObject, useCallback, useEffect } from 'react';
import { Virtuoso, VirtuosoHandle } from 'react-virtuoso';
import type { Message } from '../../types/studio';
import {
  continueGeneration,
  editAndRegenerate,
  regenerateMessage,
} from '../../stores/chatActions';
import { useChatStore } from '../../stores/chatStore';
import BrowserFrame from './BrowserFrame';
import TeamMessage from './TeamMessage';
import { useMessageFeedback } from '../../hooks/useMessageFeedback';

interface Props {
  hasMessages: boolean;
  displayMessages: Message[];
  messagesEndRef: RefObject<HTMLDivElement>;
  onSwitchBranch: (runId: string) => void;
  virtuosoRef?: RefObject<VirtuosoHandle>;
  /** 消息区滚动容器；自动跟底只操作它，避免误滚侧栏列表 */
  scrollerRef?: MutableRefObject<HTMLElement | null>;
}

export default function MessagesPanel({
  hasMessages,
  displayMessages,
  messagesEndRef,
  onSwitchBranch,
  virtuosoRef,
  scrollerRef,
}: Props) {
  const interruptedMessageId = useChatStore((s) => s.interruptedMessageId);
  const continuingId = useChatStore((s) => s.continuingId);
  const notice = useChatStore((s) => s.notice);
  const handleThumbsFeedback = useMessageFeedback();

  // 非阻断提示（如「回答已达输出上限」）6 秒后自动消失，避免长期占位。
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => {
      useChatStore.setState({ notice: null });
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const handleEditMessage = useCallback((msgId: string, newContent: string) => {
    void editAndRegenerate(msgId, newContent);
  }, []);

  const handleRegenerate = useCallback(
    (msgId: string) => {
      const idx = displayMessages.findIndex((m) => m.id === msgId);
      if (idx >= 0) {
        void regenerateMessage(idx);
      }
    },
    [displayMessages],
  );

  const handleSwitchAnswerVersion = useCallback(
    (msgId: string, direction: 'prev' | 'next') => {
      const runId = useChatStore
        .getState()
        .resolveAnswerVersionTarget(msgId, direction);
      if (!runId) return;
      void onSwitchBranch(runId);
    },
    [onSwitchBranch],
  );

  const handleSwitchUserVersion = useCallback(
    (msgId: string, direction: 'prev' | 'next') => {
      const runId = useChatStore
        .getState()
        .resolveUserVersionTarget(msgId, direction);
      if (!runId) return;
      void onSwitchBranch(runId);
    },
    [onSwitchBranch],
  );

  if (hasMessages) {
    return (
      <div className="flex flex-col flex-1 min-h-0" aria-live="polite">
        {notice ? (
          <div
            role="status"
            className="mx-auto mt-2 max-w-[min(900px,100vw)] w-full px-4 md:px-6"
          >
            <div className="flex items-start gap-2 rounded-lg border border-amber-400/50 bg-amber-400/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-200">
              <span className="flex-1">{notice}</span>
              <button
                type="button"
                aria-label="关闭提示"
                className="shrink-0 opacity-70 hover:opacity-100"
                onClick={() => useChatStore.setState({ notice: null })}
              >
                ×
              </button>
            </div>
          </div>
        ) : null}
        <Virtuoso
          ref={virtuosoRef}
          scrollerRef={(el) => {
            if (scrollerRef) scrollerRef.current = (el as HTMLElement) ?? null;
          }}
          style={{ flex: 1 }}
          totalCount={displayMessages.length}
          computeItemKey={(index) => displayMessages[index].id}
          itemContent={(index) => {
            const msg = displayMessages[index];
            return (
              <div className="max-w-[min(900px,100vw)] mx-auto w-full mb-4 md:mb-6 px-4 py-2 md:px-6">
                <TeamMessage
                  msg={msg}
                  onEditMessage={handleEditMessage}
                  onRegenerate={handleRegenerate}
                  showContinue={msg.id === interruptedMessageId}
                  onContinue={continueGeneration}
                  onSwitchUserVersion={handleSwitchUserVersion}
                  onSwitchAnswer={handleSwitchAnswerVersion}
                  isContinuing={msg.id === continuingId}
                  onThumbsFeedback={handleThumbsFeedback}
                />
              </div>
            );
          }}
        />
        <BrowserFrame />
        <div ref={messagesEndRef} />
      </div>
    );
  }

  return null;
}
