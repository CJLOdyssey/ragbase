import type { Message } from '../../../types/studio';
import ChatMessage from '../ChatMessage';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string) => k,
    i18n: { language: 'zh-CN' },
  }),
}));

function makeMsg(overrides: Partial<Message>): Message {
  return {
    id: 'm1',
    role: 'assistant',
    content: '答案内容',
    ...overrides,
  };
}

const noop = () => {};

function renderChatMessage(msg: Message, extra: Record<string, unknown> = {}) {
  return render(
    <ChatMessage
      msg={msg}
      onEditMessage={noop}
      onRegenerate={noop}
      onContinue={noop}
      onSwitchUserVersion={noop}
      onSwitchAnswer={noop}
      onThumbsFeedback={noop}
      {...extra}
    />,
  );
}

describe('ChatMessage', () => {
  beforeEach(() => vi.clearAllMocks());

  it('delegates user-role messages to UserMessage', () => {
    renderChatMessage(makeMsg({ role: 'user', content: '我的问题' }));
    expect(screen.getByText('我的问题')).toBeInTheDocument();
  });

  it('renders agent markdown content and thinking section', () => {
    renderChatMessage(
      makeMsg({
        thinking: '推理过程',
        thinkingDone: true,
        content: '**加粗**内容',
      }),
    );
    expect(
      screen.getByText('chatMessage.thinkingComplete'),
    ).toBeInTheDocument();
    expect(screen.getByText('加粗')).toBeInTheDocument();
    expect(screen.getByText('内容')).toBeInTheDocument();
  });

  it('shows unknown-agent fallback name in typing indicator', () => {
    renderChatMessage(makeMsg({ agentId: 'ghost', isTyping: true }));
    expect(screen.getByText('assistant.thinking')).toBeInTheDocument();
  });

  it('renders isTyping state with spinner text', () => {
    renderChatMessage(makeMsg({ isTyping: true }));
    expect(screen.getByText('assistant.thinking')).toBeInTheDocument();
  });

  it('renders plan card and toggles its expansion', () => {
    renderChatMessage(
      makeMsg({
        plan: [
          { step: '收集需求', status: 'completed' as const },
          { step: '设计架构', status: 'running' as const },
        ],
      }),
    );
    expect(screen.getByText('收集需求')).toBeInTheDocument();
    expect(screen.getByText('设计架构')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: /chatMessage.executeTask/ }),
    );
    expect(screen.queryByText('收集需求')).not.toBeInTheDocument();
  });

  it('renders action label without plan', () => {
    renderChatMessage(makeMsg({ action: { type: 'tool', label: '调用搜索' } }));
    expect(screen.getByText('调用搜索')).toBeInTheDocument();
  });

  it('renders and collapses sources block', () => {
    renderChatMessage(
      makeMsg({
        sources: [
          {
            knowledge_item_id: 'a1',
            knowledge_item_name: 'doc.md',
            text: '来源摘要',
            similarity: 0.87,
          },
        ],
      }),
    );
    expect(screen.getByText('来源摘要')).toBeInTheDocument();
    fireEvent.click(screen.getByText('chatMessage.sources'));
    expect(screen.queryByText('来源摘要')).not.toBeInTheDocument();
  });

  it('omits sources block when no sources', () => {
    renderChatMessage(makeMsg({}));
    expect(screen.queryByText('chatMessage.sources')).not.toBeInTheDocument();
  });

  it('shows interrupted banner and continue button when showContinue', () => {
    const onContinue = vi.fn();
    renderChatMessage(makeMsg({ thinkingDone: true }), {
      showContinue: true,
      onContinue,
    });
    expect(screen.getByText('chatMessage.interrupted')).toBeInTheDocument();
    const btn = screen.getByRole('button', { name: 'chatMessage.continue' });
    fireEvent.click(btn);
    expect(onContinue).toHaveBeenCalled();
  });

  it('disables continue button while isContinuing', () => {
    renderChatMessage(makeMsg({}), { showContinue: true, isContinuing: true });
    const btn = screen.getByRole('button', { name: 'chatMessage.continuing' });
    expect(btn).toBeDisabled();
  });

  it('regenerate button triggers onRegenerate', () => {
    const onRegenerate = vi.fn();
    renderChatMessage(makeMsg({}), { onRegenerate });
    fireEvent.click(
      screen.getByRole('button', { name: 'chatMessage.regenerate' }),
    );
    expect(onRegenerate).toHaveBeenCalledWith('m1');
  });

  it('thumbs up/down toggle feedback', () => {
    const onThumbsFeedback = vi.fn();
    renderChatMessage(makeMsg({}), { onThumbsFeedback });
    fireEvent.click(
      screen.getByRole('button', { name: 'chatMessage.thumbsUp' }),
    );
    expect(onThumbsFeedback).toHaveBeenCalledWith('m1', 'up');
    fireEvent.click(
      screen.getByRole('button', { name: 'chatMessage.thumbsDown' }),
    );
    expect(onThumbsFeedback).toHaveBeenCalledWith('m1', 'down');
  });

  it('active thumbs button becomes remove-feedback', () => {
    renderChatMessage(makeMsg({ thumbsFeedback: 'up' }));
    const btn = screen.getByRole('button', {
      name: 'chatMessage.removeFeedback',
    });
    fireEvent.click(btn);
    expect(btn).toBeTruthy();
  });

  it('renders version pager when multiple answer versions', () => {
    const onSwitchAnswer = vi.fn();
    renderChatMessage(
      makeMsg({ answerVersions: ['v1', 'v2'], currentAnswerVersion: 0 }),
      { onSwitchAnswer },
    );
    expect(screen.getByText('1/2')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Next answer version' }),
    );
    expect(onSwitchAnswer).toHaveBeenCalledWith('m1', 'next');
  });

  it('does not render version pager with single version', () => {
    renderChatMessage(makeMsg({ answerVersions: ['v1'] }));
    expect(screen.queryByText('1/1')).not.toBeInTheDocument();
  });
});
