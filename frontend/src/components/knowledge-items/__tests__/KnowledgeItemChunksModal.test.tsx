import { listKnowledgeItemChunks } from '../../../api/client/knowledgeItems';
import KnowledgeItemChunksModal from '../KnowledgeItemChunksModal';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api/client/knowledgeItems', () => ({
  listKnowledgeItemChunks: vi.fn(),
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

const knowledge_item = {
  id: 'knowledge_item-1',
  name: '产品手册.pdf',
  knowledgeItemType: 'document',
  sizeBytes: 1024,
  usageCount: 0,
  indexed: true,
  source: 'upload',
  source_ref: null,
};

describe('KnowledgeItemChunksModal', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    vi.clearAllMocks();
  });

  const renderModal = () =>
    render(
      <QueryClientProvider client={queryClient}>
        <KnowledgeItemChunksModal knowledge_item={knowledge_item} onClose={vi.fn()} />
      </QueryClientProvider>,
    );

  it('renders title with knowledge_item name', () => {
    renderModal();
    expect(screen.getByText('knowledgeItems.chunks.title · 产品手册.pdf')).toBeTruthy();
  });

  it('shows FastGPT-aligned chunk cards without CHUNK label or chunk tags', async () => {
    vi.mocked(listKnowledgeItemChunks).mockResolvedValue([
      { id: 'c1', text: '支持三种部署模式', tags: ['spec'], metadata: {} },
      { id: 'c2', text: '私有化部署需 4 核 8G', tags: [], metadata: {} },
    ]);
    renderModal();
    await waitFor(() => {
      expect(screen.getByText('支持三种部署模式')).toBeTruthy();
    });
    expect(screen.getByText('私有化部署需 4 核 8G')).toBeTruthy();
    expect(screen.queryByText('spec')).toBeNull();
    expect(screen.queryByText('CHUNK')).toBeNull();
  });

  it('shows empty state when no chunks', async () => {
    vi.mocked(listKnowledgeItemChunks).mockResolvedValue([]);
    renderModal();
    await waitFor(() => {
      expect(screen.getByText('knowledgeItems.chunks.empty')).toBeTruthy();
    });
  });
});
