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
    exportKnowledgeItemChunks: vi.fn().mockResolvedValue(undefined),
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
  it('shows failed status and three FastGPT-aligned actions', async () => {
    renderPage();
    expect(await screen.findByTestId('detail-status-failed')).toBeTruthy();
    expect(screen.getByText('first chunk')).toBeTruthy();
    expect(screen.getByText('second chunk')).toBeTruthy();
    expect(mocks.listAllKnowledgeItemChunks).toHaveBeenCalledWith('a1');
    expect(screen.getByTestId('detail-export-action')).toHaveTextContent('导出分块');
    expect(screen.getByTestId('detail-retrain-action')).toHaveTextContent('调整训练参数');
    expect(screen.getByTestId('detail-insert-action')).toHaveTextContent('插入数据');
    expect(screen.queryByTestId('detail-index-action')).toBeNull();
    expect(screen.queryByText('CHUNK')).toBeNull();
  });

  it('polls progress for a queued reindex even when cached indexed is true', async () => {
    mocks.getKnowledgeItem.mockResolvedValue({
      ...DOC,
      indexError: null,
      indexed: true,
      indexStatus: 'queued',
    });
    renderPage();
    expect(await screen.findByTestId('detail-status-processing')).toBeTruthy();
    await waitFor(() => expect(mocks.getIndexProgress).toHaveBeenCalledWith('a1'));
  });

  it('navigates to the retrain page instead of opening a modal', async () => {
    mocks.getKnowledgeItem.mockResolvedValue({
      ...DOC,
      parseConfig: { chunk_size: 800, overlap: 80, index_size: 1024 },
    });
    renderPage();
    const retrain = await screen.findByTestId('detail-retrain-action');
    fireEvent.click(retrain);
    expect(navMock).toHaveBeenCalledWith('/knowledge-items/a1/retrain');
    expect(screen.queryByTestId('reindex-params')).toBeNull();
  });

  it('exports chunks directly from the single export button', async () => {
    renderPage();
    await screen.findByTestId('detail-status-failed');
    fireEvent.click(screen.getByTestId('detail-export-action'));
    await waitFor(() =>
      expect(mocks.exportKnowledgeItemChunks).toHaveBeenCalledWith('a1', 'handbook.pdf'),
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

  it('merges item parse snapshot over KB defaults and shows real index_size', async () => {
    kbState.data = {
      id: 'kb-1',
      name: 'KB',
      parserConfig: {
        pdf_enhanced_parsing: true,
        processing_mode: 'qa',
        title_index: true,
        image_index: false,
        chunk_size: 500,
        overlap: 50,
        index_size: 512,
      },
    };
    mocks.getKnowledgeItem.mockResolvedValue({
      ...DOC,
      source: 'url',
      rawTextLength: 3456,
      parseConfig: {
        processing_mode: 'chunk',
        chunk_size: 900,
        overlap: 90,
        index_size: 1024,
        pdf_enhanced_parsing: false,
      },
    });
    renderPage();
    const panel = await screen.findByTestId('ki-info-panel');
    expect(panel).toHaveTextContent('分块存储');
    expect(panel).not.toHaveTextContent('QA 存储');
    expect(panel).toHaveTextContent('网页链接');
    expect(panel).toHaveTextContent('3456');
    expect(screen.getByText('分块大小').parentElement).toHaveTextContent('分块大小900');
    // overlap=90 不能被误当成「索引大小」展示，必须展示 index_size=1024。
    expect(screen.getByText('索引大小').parentElement).toHaveTextContent('索引大小1024');
  });
});
