import { useEffect, useRef, useState } from 'react';
import type * as React from 'react';
import { ChevronDown, ChevronUp, Loader2, Sparkles } from '@/components/icons/modules';
import type { Message } from '../../types/studio';
import { ThinkingMarkdown } from './thinking';
import UiButton from '@/ui/button';

const THINKING_STATE_META = {
  done: { icon: Sparkles, labelKey: 'chatMessage.thinkingComplete' },
  stopped: { icon: Sparkles, labelKey: 'chatMessage.thinkingStopped' },
  pending: { icon: Loader2, labelKey: 'chatMessage.thinkingPending' },
} as const;

type ThinkingState = keyof typeof THINKING_STATE_META;

function ThinkingBody({
  thinking,
  bodyRef,
  animate,
  t,
}: {
  thinking: string;
  bodyRef: React.RefObject<HTMLDivElement>;
  animate?: boolean;
  t: (key: string) => string;
}) {
  const paragraphs = thinking
    .split(/\n{2,}/)
    .map((node) => node.trim())
    .filter(Boolean);
  return (
    <div
      className={`mt-2 grid ${animate ? 'animate-slide-down' : ''}`}
      style={{ gridTemplateRows: animate ? undefined : '1fr' }}
    >
      <div
        className="relative max-h-[420px] overflow-y-auto overflow-hidden text-base text-[var(--color-text-subtle)] leading-[1.65]"
        ref={bodyRef}
      >
        <div className="relative pl-4">
          <div className="absolute left-2 top-0 bottom-0 w-px bg-[var(--color-border)] pointer-events-none" />
          {paragraphs.map((paragraph, i) => (
            <div
              key={i}
              className="relative mb-2.5 last:mb-0 leading-[1.65] pl-3"
            >
              <div className="absolute -left-3 top-[6px] w-2 h-2 rounded-full bg-[var(--color-text-subtle)] border-2 border-[var(--color-surface)] z-10" />
              <div className="text-[var(--color-text-subtle)]">
                <ThinkingMarkdown t={t}>{paragraph}</ThinkingMarkdown>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ThinkingSection({
  msg,
  color,
  showContinue,
  t,
}: {
  msg: Message;
  color: string;
  showContinue?: boolean;
  t: (key: string) => string;
}) {
  const [isExpanded, setIsExpanded] = useState(true);
  const bodyRef = useRef<HTMLDivElement>(null);
  const thinking = msg.thinking ?? '';
  const toggle = () => setIsExpanded(!isExpanded);

  // 思考内容流式更新时跟随到底；用户手动滚动离开底部则暂停跟随。
  const atBottomRef = useRef(true);
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const onScroll = () => {
      const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
      if (atBottom !== atBottomRef.current) atBottomRef.current = atBottom;
    };
    el.addEventListener('scroll', onScroll);
    return () => el.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const el = bodyRef.current;
    if (el && isExpanded && atBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [msg.thinking?.length, isExpanded]);

  if (!thinking) return null;
  const state: ThinkingState = msg.thinkingDone
    ? 'done'
    : showContinue
      ? 'stopped'
      : 'pending';
  const { icon: StateIcon, labelKey } = THINKING_STATE_META[state];

  if (state === 'stopped') {
    return (
      <div className="mb-3">
        <div className="inline-flex items-center gap-1.5 p-0 bg-none border-none cursor-default text-xs font-medium text-[var(--color-text-subtle)] transition-colors duration-150 hover:text-[var(--color-text-primary)]">
          <StateIcon size={14} className={color} />
          <span>{t(labelKey)}</span>
        </div>
        <ThinkingBody thinking={thinking} bodyRef={bodyRef} t={t} />
      </div>
    );
  }

  return (
    <div className="mb-3">
      <UiButton
        className="inline-flex items-center gap-1.5 p-0 bg-none border-none cursor-pointer text-xs font-medium text-[var(--color-text-subtle)] transition-colors duration-150 hover:text-[var(--color-text-primary)]"
        onClick={toggle}
        aria-expanded={isExpanded}
      >
        <StateIcon
          size={14}
          className={`${color} ${state === 'pending' ? 'animate-spin' : ''}`}
        />
        <span>{t(labelKey)}</span>
        {state === 'done' && (
          <span className="text-xs text-[var(--color-text-subtle)] ml-1">
            {Math.max(1, Math.round(thinking.length / 50))}
            {t('chatMessage.seconds')}
          </span>
        )}
        <span className="text-xs text-[var(--color-text-subtle)]">
          {isExpanded ? t('chatMessage.collapse') : t('chatMessage.expand')}
        </span>
        {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </UiButton>
      {isExpanded && (
        <ThinkingBody thinking={thinking} bodyRef={bodyRef} animate t={t} />
      )}
    </div>
  );
}
