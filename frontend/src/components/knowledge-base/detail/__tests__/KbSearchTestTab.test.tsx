import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestProviders } from '../../../../test/setup';
import KbSearchTestTab from '../KbSearchTestTab';
import type { KbSearchConfig } from '../kbDetailTypes';

const { testRetrievalMock } = vi.hoisted(() => ({
  testRetrievalMock: vi.fn(),
}));

vi.mock('../../../../api/client/ragTest', () => ({
  testRetrieval: testRetrievalMock,
}));

vi.mock('../../../auth/AuthContext', () => ({
  useAuth: () => ({ user: { userId: 'u-42' } }),
}));

const KB = {
  id: 'kb-1',
  name: '测试库',
  description: '',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

const CONFIG: KbSearchConfig = {
  topK: 3,
  threshold: 0.85,
  method: 'hybrid',
  rewrite: false,
  rerank: false,
  limit: 4000,
  tags: [],
};

describe('KbSearchTestTab', { tags: ['unit'] }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('passes similarity threshold to backend and renders returned sources verbatim', async () => {
    testRetrievalMock.mockResolvedValue({
      originalQuery: '部署方式',
      query: '部署方式',
      hitCount: 1,
      embeddingConfigured: true,
      similarity: 0.85,
      sources: [
        {
          knowledgeItemId: 'item-1',
          knowledgeItemName: '手册.pdf',
          text: '返回分块内容',
          // 低于前端阈值也不得二次过滤：阈值口径已统一由后端执行。
          similarity: 0.4,
        },
      ],
    });

    const { container } = render(
      <TestProviders>
        <KbSearchTestTab kb={KB} config={CONFIG} onOpenConfig={() => {}} />
      </TestProviders>,
    );

    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: '部署方式' },
    });
    fireEvent.click(container.querySelector('.kb-search-test__run')!);

    await waitFor(() => expect(testRetrievalMock).toHaveBeenCalledTimes(1));
    expect(testRetrievalMock.mock.calls[0][0]).toMatchObject({
      query: '部署方式',
      knowledgeBaseId: 'kb-1',
      similarity: 0.85,
    });
    expect(await screen.findByText('返回分块内容')).toBeTruthy();
    const raw = localStorage.getItem('ragbase.search-history.u-42.kb-1');
    expect(raw).toBeTruthy();
    expect(JSON.parse(raw!)[0].hits).toBe(1);
  });
});
