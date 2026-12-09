import {
  exportRetrievalLogs,
  getRetrievalStats,
  listRetrievalLogs,
  type RetrievalLogItem,
} from '../../../api/client/retrievalLogs';
import RetrievalLogPage from '../RetrievalLogPage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api/client/retrievalLogs', () => ({
  listRetrievalLogs: vi.fn(),
  getRetrievalStats: vi.fn(),
  exportRetrievalLogs: vi.fn(),
}));

// 页面按登录角色决定是否显示“全站 / 仅我”切换；测试固定为审计角色。
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'admin-login', username: 'admin-login', roles: ['admin'] },
  }),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: {
      changeLanguage: vi.fn(),
      language: 'zh-CN',
    },
  }),
}));

function makeLog(overrides: Partial<RetrievalLogItem> = {}): RetrievalLogItem {
  return {
    id: 'log-1',
    query: '测试查询',
    sessionId: null,
    userId: 'admin-login',
    userName: 'admin-login',
    latencyMs: 150,
    hitCount: 1,
    topK: 5,
    rerank: false,
    minScore: null,
    sources: [
      {
        knowledge_item_id: 'item-1',
        knowledge_item_name: '请假与考勤制度.txt',
        similarity: 0.95,
        text: '年假原则上不跨年结转。',
        knowledge_base_id: 'kb-1',
        knowledge_base_name: '制度库',
      },
    ],
    createdAt: '2024-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('RetrievalLogPage', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
        },
      },
    });
    vi.clearAllMocks();
    vi.mocked(getRetrievalStats).mockResolvedValue({
      latencyDistribution: [],
      hitRate: {
        total: 0,
        emptyRecall: 0,
        hitRecall: 0,
        emptyRecallRate: 0,
      },
      volumeTrend: [],
      dailyActivity: [],
      latencyPercentiles: { p50: 0, p90: 0, max: 0 },
    });
  });

  const renderWithClient = (
    ui: React.ReactElement,
    { route = '/retrieval-logs' }: { route?: string } = {},
  ) => {
    return render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
      </QueryClientProvider>,
    );
  };

  it('renders retrieval log page title', async () => {
    vi.mocked(listRetrievalLogs).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
    });

    renderWithClient(<RetrievalLogPage />);

    await waitFor(() => {
      expect(screen.getByText('retrievalLogs.title')).toBeInTheDocument();
    });
  });

  it('displays filter controls and data scope', async () => {
    vi.mocked(listRetrievalLogs).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
    });

    renderWithClient(<RetrievalLogPage />);

    await waitFor(() => {
      expect(screen.getByText('retrievalLogs.emptyOnly')).toBeInTheDocument();
      expect(screen.getByText('retrievalLogs.maxLatency')).toBeInTheDocument();
      // 审计角色默认全站：页面明确说明数据范围，不再含糊。
      expect(
        screen.getByText('retrievalLogs.scopeAllHint'),
      ).toBeInTheDocument();
      expect(screen.getByTestId('scope-all')).toBeInTheDocument();
    });
  });

  it('shows empty state when no logs', async () => {
    vi.mocked(listRetrievalLogs).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
    });

    renderWithClient(<RetrievalLogPage />);

    await waitFor(() => {
      expect(screen.getByText('retrievalLogs.noLogs')).toBeInTheDocument();
    });
  });

  it('renders log items with knowledge base and hit count', async () => {
    vi.mocked(listRetrievalLogs).mockResolvedValue({
      items: [makeLog()],
      total: 1,
      page: 1,
      pageSize: 20,
    });

    renderWithClient(<RetrievalLogPage />);

    await waitFor(() => {
      expect(screen.getByText('测试查询')).toBeInTheDocument();
      // 知识库列不再是素材名：显示解析后的 KB 名。
      expect(screen.getByText('制度库')).toBeInTheDocument();
      expect(
        screen.getByText('retrievalLogs.hitCountTag'),
      ).toBeInTheDocument();
      expect(screen.getAllByText('150ms').length).toBeGreaterThan(0);
    });
  });

  it('marks hits whose similarity is below the relevance threshold', async () => {
    vi.mocked(listRetrievalLogs).mockResolvedValue({
      items: [
        makeLog({
          sources: [
            {
              knowledge_item_id: 'item-1',
              knowledge_item_name: '旧制度.txt',
              similarity: 0.55,
              text: '这是一段低相关正文。',
              knowledge_base_name: '制度库',
            },
          ],
        }),
      ],
      total: 1,
      page: 1,
      pageSize: 20,
    });

    renderWithClient(<RetrievalLogPage />);

    await waitFor(() => {
      expect(screen.getByText('retrievalLogs.lowRelevance')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('测试查询'));
    await waitFor(() => {
      expect(
        screen.getByText('retrievalLogs.lowRelevanceHint'),
      ).toBeInTheDocument();
      expect(screen.getByText('这是一段低相关正文。')).toBeInTheDocument();
    });
  });

  it('shows empty-recall diagnostics with threshold and topK', async () => {
    vi.mocked(listRetrievalLogs).mockResolvedValue({
      items: [
        makeLog({ sources: [], hitCount: 0, minScore: 0.75, topK: 8 }),
      ],
      total: 1,
      page: 1,
      pageSize: 20,
    });

    renderWithClient(<RetrievalLogPage />);

    fireEvent.click(await screen.findByText('测试查询'));

    await waitFor(() => {
      expect(
        screen.getByText('retrievalLogs.emptyReasonTitle'),
      ).toBeInTheDocument();
      expect(
        screen.getByText('retrievalLogs.emptyReasonWithThreshold'),
      ).toBeInTheDocument();
    });
  });

  it('toggles source list between first 3 and all chunks', async () => {
    const sources = Array.from({ length: 5 }, (_, i) => ({
      knowledge_item_id: `item-${i}`,
      knowledge_item_name: `文档${i}.txt`,
      similarity: 0.9,
      text: `正文${i}`,
    }));
    vi.mocked(listRetrievalLogs).mockResolvedValue({
      items: [makeLog({ sources })],
      total: 1,
      page: 1,
      pageSize: 20,
    });

    renderWithClient(<RetrievalLogPage />);
    fireEvent.click(await screen.findByText('测试查询'));

    await waitFor(() => {
      expect(screen.getByText('正文2')).toBeInTheDocument();
      expect(screen.queryByText('正文4')).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('retrievalLogs.expandSources'));
    await waitFor(() => {
      expect(screen.getByText('正文4')).toBeInTheDocument();
      expect(screen.getByText('retrievalLogs.collapseSources')).toBeInTheDocument();
    });
  });

  it('toggles empty only filter', async () => {
    vi.mocked(listRetrievalLogs).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
    });

    renderWithClient(<RetrievalLogPage />);

    await waitFor(() => {
      const checkbox = screen.getByRole('checkbox');
      fireEvent.click(checkbox);
    });

    await waitFor(() => {
      expect(listRetrievalLogs).toHaveBeenCalledWith(
        expect.objectContaining({
          empty_only: true,
        }),
      );
    });
  });

  it('sets max latency filter', async () => {
    vi.mocked(listRetrievalLogs).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
    });

    renderWithClient(<RetrievalLogPage />);

    await waitFor(() => {
      const input = screen.getByPlaceholderText('0');
      fireEvent.change(input, { target: { value: '500' } });
    });

    await waitFor(() => {
      expect(listRetrievalLogs).toHaveBeenCalledWith(
        expect.objectContaining({
          max_latency_ms: 500,
        }),
      );
    });
  });

  it('restores max latency filter from URL', async () => {
    // URL 为唯一事实源：刷新/分享链接可直接还原最大延迟筛选。
    vi.mocked(listRetrievalLogs).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
    });

    renderWithClient(<RetrievalLogPage />, {
      route: '/retrieval-logs?max_latency=500',
    });

    await waitFor(() => {
      expect(listRetrievalLogs).toHaveBeenCalledWith(
        expect.objectContaining({
          max_latency_ms: 500,
        }),
      );
      // 加载完成后工具栏（含激活标签）才渲染，与请求断言同处等待。
      expect(
        screen.getByText('retrievalLogs.latencyFilterTag'),
      ).toBeInTheDocument();
    });
  });

  it('searches query content and syncs q to URL', async () => {
    vi.mocked(listRetrievalLogs).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
    });

    renderWithClient(<RetrievalLogPage />);

    const input = await screen.findByPlaceholderText(
      'retrievalLogs.searchPlaceholder',
    );
    fireEvent.change(input, { target: { value: '年假' } });

    // 防抖 350ms 后写入 URL 并触发请求。
    await waitFor(
      () => {
        expect(listRetrievalLogs).toHaveBeenLastCalledWith(
          expect.objectContaining({ q: '年假', page: 1 }),
        );
      },
      { timeout: 2000 },
    );
  });

  it('exports CSV with the active filters', async () => {
    vi.mocked(listRetrievalLogs).mockResolvedValue({
      items: [makeLog()],
      total: 1,
      page: 1,
      pageSize: 20,
    });
    vi.mocked(exportRetrievalLogs).mockResolvedValue();

    renderWithClient(<RetrievalLogPage />, {
      route: '/retrieval-logs?empty=1&max_latency=500&q=年假',
    });

    const exportButton = await screen.findByTestId('logs-export');
    await waitFor(() => expect(exportButton).not.toBeDisabled());
    fireEvent.click(exportButton);

    await waitFor(() => {
      expect(exportRetrievalLogs).toHaveBeenCalledWith(
        expect.objectContaining({
          empty_only: true,
          max_latency_ms: 500,
          q: '年假',
          scope: 'all',
        }),
      );
    });
  });

  it('switches data scope back to mine', async () => {
    vi.mocked(listRetrievalLogs).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
    });

    renderWithClient(<RetrievalLogPage />);

    fireEvent.click(await screen.findByTestId('scope-mine'));

    await waitFor(() => {
      expect(listRetrievalLogs).toHaveBeenLastCalledWith(
        expect.objectContaining({ scope: 'mine' }),
      );
    });
  });

  it('restores the cursor stack and resets pagination when filters change', async () => {
    vi.mocked(listRetrievalLogs).mockImplementation(async (params) => ({
      items: [],
      total: 40,
      page: params?.page ?? 1,
      pageSize: 20,
      nextCursor: params?.cursor === 'cursor-2' ? 'cursor-3' : 'cursor-2',
    }));

    renderWithClient(<RetrievalLogPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'common.next' }));
    await waitFor(() =>
      expect(listRetrievalLogs).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 2, cursor: 'cursor-2' }),
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: 'common.prev' }));
    await waitFor(() =>
      expect(listRetrievalLogs).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 1, cursor: undefined }),
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: 'common.next' }));
    await waitFor(() =>
      expect(listRetrievalLogs).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 2, cursor: 'cursor-2' }),
      ),
    );
    fireEvent.click(screen.getByRole('checkbox'));
    await waitFor(() =>
      expect(listRetrievalLogs).toHaveBeenLastCalledWith(
        expect.objectContaining({
          page: 1,
          cursor: undefined,
          empty_only: true,
        }),
      ),
    );
  });

  it('shows pagination when total > page_size', async () => {
    vi.mocked(listRetrievalLogs).mockResolvedValue({
      items: Array.from({ length: 20 }, (_, i) =>
        makeLog({ id: `log-${i}`, query: `查询${i}`, sources: [] }),
      ),
      total: 50,
      page: 1,
      pageSize: 20,
    });

    renderWithClient(<RetrievalLogPage />);

    await waitFor(() => {
      expect(screen.getByText('common.prev')).toBeInTheDocument();
      expect(screen.getByText('common.next')).toBeInTheDocument();
    });
  });
});
