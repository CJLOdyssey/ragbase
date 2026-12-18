import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestProviders } from '../../../test/setup';
import type { KnowledgeItem } from '../../../types/knowledgeItems';
import KnowledgeItemDetailPage from '../KnowledgeItemDetailPage';

const { mocks, kbMocks, kbState, navMock } = vi.hoisted(() => ({
  mocks: {
    getKnowledgeItem: vi.fn(),
    listAllKnowledgeItemChunks: vi.fn(),
    listKnowledgeItemChunks: vi.fn(),
    deleteKnowledgeItem: vi.fn(),
    deleteKnowledgeItemChunk: vi.fn(),
    renameKnowledgeItem: vi.fn(),
    setKnowledgeItemTags: vi.fn(),
    toggleKnowledgeItemChunk: vi.fn(),
    addKnowledgeItemChunk: vi.fn(),
    updateKnowledgeItemChunk: vi.fn(),
    addQaChunks: vi.fn(),
    indexKnowledgeItem: vi.fn().mockResolvedValue({ indexed: true, chunks: 2 }),
    retryIndexKnowledgeItem: vi.fn().mockResolvedValue({ retrying: true }),
    getIndexProgress: vi.fn().mockResolvedValue({
      stage: null,
      percentage: 0,
      message: '',
    }),
    getKnowledgeItemContent: vi.fn().mockResolvedValue({
      content: 'original text',
      truncated: false,
      knowledgeItemType: 'document',
    }),
  },
  kbMocks: {
    listKnowledgeBases: vi.fn().mockResolvedValue([]),
    assignKnowledgeItemToKb: vi.fn().mockResolvedValue({ assigned: true }),
  },
  kbState: {
    data: undefined as
      | {
          id: string;
          name: string;
          parserConfig: Record<string, unknown>;
        }
      | undefined,
  },
  navMock: vi.fn(),
}));

vi.mock('../../../api/client/knowledgeItems', () => mocks);
vi.mock('../../../api/client/knowledgeBases', () => kbMocks);
vi.mock('../../knowledge-base/detail/useKbDetail', () => ({
  useKbDetail: () => ({ data: kbState.data }),
}));
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return {
    ...actual,
    useParams: () => ({ id: 'a1' }),
    useNavigate: () => navMock,
  };
});

const DOC: KnowledgeItem = {
  id: 'a1',
  name: 'handbook.pdf',
  knowledgeItemType: 'document',
  knowledgeBaseId: 'kb-1',
  sizeBytes: 2048,
  usageCount: 1,
  indexed: false,
  indexError: 'startxref not found',
  tags: ['manual'],
};

const IMG: KnowledgeItem = {
  id: 'a1',
  name: 'cover.png',
  knowledgeItemType: 'image',
  sizeBytes: 1024,
  usageCount: 0,
  indexed: false,
  tags: [],
};

const CHUNKS = [
  {
    id: 'c1',
    enabled: true,
    text: 'first chunk',
    tags: [],
    metadata: { chunk_index: 0 },
  },
  {
    id: 'c2',
    enabled: false,
    text: 'second chunk',
    tags: [],
    metadata: { chunk_index: 1 },
  },
];

function renderPage() {
  return render(
    <TestProviders>
      <KnowledgeItemDetailPage />
    </TestProviders>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  kbState.data = undefined;
  mocks.getKnowledgeItem.mockResolvedValue(DOC);
  mocks.listAllKnowledgeItemChunks.mockResolvedValue(CHUNKS);
  mocks.getKnowledgeItemContent.mockResolvedValue({
    content: 'original text',
    truncated: false,
    knowledgeItemType: 'document',
  });
  mocks.getIndexProgress.mockResolvedValue({
    stage: null,
    percentage: 0,
    message: '',
  });
  kbMocks.listKnowledgeBases.mockResolvedValue([]);
});

describe('KnowledgeItemDetailPage', { tags: ['unit'] }, () => {
  it('shows failed status and indexes directly when no params were saved', async () => {
    renderPage();
    expect(await screen.findByTestId('detail-status-failed')).toBeTruthy();
    expect(screen.getByText('first chunk')).toBeTruthy();
    expect(screen.getByText('second chunk')).toBeTruthy();
    expect(mocks.listAllKnowledgeItemChunks).toHaveBeenCalledWith('a1');

    // 从未提交过参数：头部只有「建立索引」，不再提供文件级重试
    const index = screen.getByTestId('detail-index-action');
    expect(index).toHaveTextContent('建立索引');
    expect(screen.queryByTestId('detail-retrain-action')).toBeNull();
    expect(screen.queryByTestId('detail-more-actions')).toBeNull();

    fireEvent.click(index);
    await waitFor(() =>
      expect(mocks.indexKnowledgeItem).toHaveBeenCalledWith('a1', undefined),
    );
    expect(mocks.retryIndexKnowledgeItem).not.toHaveBeenCalled();
  });

  it('reindexes with parameters taken from the saved snapshot', async () => {
    mocks.getKnowledgeItem.mockResolvedValue({
      ...DOC,
      parseConfig: {
        chunk_size: 800,
        overlap: 80,
        param_mode: 'custom',
        chunk_mode: 'length',
        max_chunk_size: 2000,
        index_size: 512,
        chunk_condition: 'length',
        chunk_length_threshold: 1200,
        processing_mode: 'chunk',
        pdf_enhanced_parsing: true,
      },
    });
    renderPage();
    const retrain = await screen.findByTestId('detail-retrain-action');
    expect(retrain).toHaveTextContent('调整训练参数');

    fireEvent.click(retrain);
    expect(await screen.findByTestId('reindex-params')).toBeTruthy();
    expect(screen.getByTestId('reindex-maxChunkSize')).toHaveValue(2000);

    fireEvent.change(screen.getByTestId('reindex-maxChunkSize'), {
      target: { value: '1200' },
    });
    fireEvent.click(screen.getByTestId('reindex-next'));
    fireEvent.click(screen.getByTestId('reindex-next'));
    fireEvent.click(screen.getByTestId('reindex-submit'));

    await waitFor(() =>
      expect(mocks.indexKnowledgeItem).toHaveBeenCalledWith('a1', expect.objectContaining({
        paramMode: 'custom',
        chunkMode: 'length',
        maxChunkSize: 1200,
        indexSize: 512,
        chunkCondition: 'length',
        chunkLengthThreshold: 1200,
        processingMode: 'chunk',
        pdfEnhancedParsing: true,
      })),
    );
  });

  it('opens the original image in a new tab instead of a text modal', async () => {
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
    mocks.getKnowledgeItem.mockResolvedValue(IMG);
    renderPage();
    expect(await screen.findByTestId('detail-status-noIndex')).toBeTruthy();
    expect(screen.getByTestId('detail-insert-action')).toBeDisabled();

    const view = screen.getByTestId('view-original-content');
    expect(view).toHaveTextContent('查看原始内容');
    fireEvent.click(view);
    expect(openSpy).toHaveBeenCalledWith(
      '/api/knowledge-items/a1/file?inline=1',
      '_blank',
      'noopener,noreferrer',
    );
    openSpy.mockRestore();
  });

  it('shows original_text instead of rewritten QA text', async () => {
    mocks.listAllKnowledgeItemChunks.mockResolvedValue([
      {
        id: 'c1',
        enabled: true,
        text: 'Q: 问题\nA: 改写后的答案',
        tags: [],
        metadata: { original_text: '原始段落内容', chunk_index: 0 },
      },
    ]);
    renderPage();
    expect(await screen.findByText('原始段落内容')).toBeTruthy();
    expect(screen.queryByText('改写后的答案')).toBeNull();
  });

  it('renders parser config driven metadata in info panel', async () => {
    kbState.data = {
      id: 'kb-1',
      name: 'KB',
      parserConfig: {
        pdf_enhanced_parsing: true,
        processing_mode: 'qa',
        title_index: true,
        image_index: false,
        auto_supp_index: true,
        chunk_size: 500,
        overlap: 50,
      },
    };
    renderPage();
    expect(await screen.findByText('QA 存储')).toBeTruthy();
    expect(screen.getByText('handbook.pdf', { selector: 'p' })).toBeTruthy();
  });
});
