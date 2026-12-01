import {
  getRetrievalStats,
  listRetrievalLogs,
} from '../../../api/client/retrievalLogs';
import RetrievalLogPage from '../RetrievalLogPage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api/client/retrievalLogs', () => ({
  listRetrievalLogs: vi.fn(),
  getRetrievalStats: vi.fn(),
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
      page_size: 20,
    });

    renderWithClient(<RetrievalLogPage />);

    await waitFor(() => {
      expect(screen.getByText('retrievalLogs.title')).toBeInTheDocument();
    });
  });

  it('displays filter controls', async () => {
    vi.mocked(listRetrievalLogs).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 20,
    });

    renderWithClient(<RetrievalLogPage />);

    await waitFor(() => {
      expect(screen.getByText('retrievalLogs.emptyOnly')).toBeInTheDocument();
      expect(screen.getByText('retrievalLogs.maxLatency')).toBeInTheDocument();
    });
  });

  it('shows empty state when no logs', async () => {
    vi.mocked(listRetrievalLogs).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 20,
    });

    renderWithClient(<RetrievalLogPage />);

    await waitFor(() => {
      expect(screen.getByText('retrievalLogs.noLogs')).toBeInTheDocument();
    });
  });

  it('renders log items', async () => {
    const mockLogs = {
      items: [
        {
          id: 'log-1',
          query: '测试查询',
          sources: [
            {
              id: 'source-1',
              content: '相关内容',
              score: 0.95,
              metadata: { title: '文档1' },
            },
          ],
          latencyMs: 150,
          createdAt: '2024-01-01T00:00:00Z',
        },
      ],
      total: 1,
      page: 1,
      page_size: 20,
    };

    vi.mocked(listRetrievalLogs).mockResolvedValue(mockLogs);

    renderWithClient(<RetrievalLogPage />);

    await waitFor(() => {
      expect(screen.getByText('测试查询')).toBeInTheDocument();
      // LatencyBar 汇总与行内数值都会渲染 150ms，断言存在即可。
      expect(screen.getAllByText('150ms').length).toBeGreaterThan(0);
    });
  });

  it('toggles empty only filter', async () => {
    vi.mocked(listRetrievalLogs).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 20,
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
      page_size: 20,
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
      page_size: 20,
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

  it('displays source details', async () => {
    const mockLogs = {
      items: [
        {
          id: 'log-1',
          query: '测试查询',
          sources: [
            {
              id: 'source-1',
              content: '相关内容1',
              score: 0.95,
              metadata: { title: '文档1' },
            },
            {
              id: 'source-2',
              content: '相关内容2',
              score: 0.85,
              metadata: { title: '文档2' },
            },
          ],
          latencyMs: 150,
          createdAt: '2024-01-01T00:00:00Z',
        },
      ],
      total: 1,
      page: 1,
      page_size: 20,
    };

    vi.mocked(listRetrievalLogs).mockResolvedValue(mockLogs);

    renderWithClient(<RetrievalLogPage />);

    await waitFor(() => {
      expect(screen.getByText('2 sources')).toBeInTheDocument();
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
    const mockLogs = {
      items: Array.from({ length: 20 }, (_, i) => ({
        id: `log-${i}`,
        query: `查询${i}`,
        sources: [],
        latencyMs: 100,
        createdAt: '2024-01-01T00:00:00Z',
      })),
      total: 50,
      page: 1,
      page_size: 20,
    };

    vi.mocked(listRetrievalLogs).mockResolvedValue(mockLogs);

    renderWithClient(<RetrievalLogPage />);

    await waitFor(() => {
      expect(screen.getByText('common.prev')).toBeInTheDocument();
      expect(screen.getByText('common.next')).toBeInTheDocument();
    });
  });
});
