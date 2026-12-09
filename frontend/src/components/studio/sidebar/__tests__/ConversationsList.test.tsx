import { TestProviders } from '../../../../test/setup';
import type { Conversation } from '../../../../types/studio';
import ConversationsList from '../ConversationsList';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const baseProps = {
  activeConvId: null as string | null,
  selectedAgentId: null as string | null,
  onSelect: vi.fn(),
  onDelete: vi.fn(),
};

function renderList(conversations: Conversation[]) {
  return render(
    <TestProviders>
      <ConversationsList {...baseProps} conversations={conversations} />
    </TestProviders>,
  );
}

// 待回复在行内只留圆点，可读文案挂在 aria-label 上
const pendingDot = () => screen.queryByRole('img', { name: '等待回复' });

describe('ConversationsList 回复状态点', () => {
  it('有运行记录（runCount > 0，消息未加载）时不显示待回复点', () => {
    // 会话列表来自后端 sessions：messages 恒为空，回复状态由 run_count 判定。
    const conv: Conversation = {
      id: 'c1',
      title: '会话A',
      messages: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      runCount: 3,
    };
    renderList([conv]);
    expect(pendingDot()).toBeNull();
    expect(screen.getByText('会话A')).toBeInTheDocument();
  });

  it('无运行记录且无消息时显示待回复点', () => {
    const conv: Conversation = {
      id: 'c2',
      title: '会话B',
      messages: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      runCount: 0,
    };
    renderList([conv]);
    expect(pendingDot()).not.toBeNull();
  });

  it('已有助手回复时不显示待回复点', () => {
    const conv: Conversation = {
      id: 'c3',
      title: '会话C',
      messages: [
        { id: 'm1', role: 'user', content: 'q' },
        { id: 'm2', role: 'pm', content: 'a' },
      ],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    renderList([conv]);
    expect(pendingDot()).toBeNull();
  });

  it('标题超长交给 CSS 截断，全文留在 data 属性上供自定义提示读取', () => {
    const conv: Conversation = {
      id: 'c4',
      title: '这是一个非常长的会话标题'.repeat(4),
      messages: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      runCount: 1,
    };
    renderList([conv]);
    expect(screen.getByText(conv.title)).toHaveAttribute('data-session-title');
  });
});
