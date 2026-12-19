import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestProviders } from '../../../test/setup';
import type { KnowledgeItem } from '../../../types/knowledgeItems';
import KnowledgeItemRetrainPage from '../KnowledgeItemRetrainPage';

const { dataMocks, navMock, toastMock, kbState } = vi.hoisted(() => ({
  dataMocks: {
    getKnowledgeItem: vi.fn(),
    indexKnowledgeItem: vi.fn().mockResolvedValue({ indexed: true }),
    previewKnowledgeItemParse: vi.fn().mockResolvedValue({
      total: 1,
      chunks: [{ index: 0, text: '预览内容', tags: [], metadata: {} }],
      processingMode: 'chunk',
      parseEngine: 'text',
    }),
  },
  navMock: vi.fn(),
  toastMock: vi.fn(),
  kbState: {
    data: {
      id: 'kb-1',
      name: 'KB',
      parserConfig: {
        chunk_size: 500,
        overlap: 50,
        index_size: 512,
        chunk_condition: 'length',
        chunk_length_threshold: 1000,
        processing_mode: 'chunk',
        param_mode: 'default',
      },
    },
  },
}));

vi.mock('../../../data/knowledge_items', () => dataMocks);
vi.mock('../../knowledge-base/detail/useKbDetail', () => ({
  useKbDetail: () => ({ data: kbState.data, isLoading: false }),
}));
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return {
    ...actual,
    useParams: () => ({ id: 'a1' }),
    useNavigate: () => navMock,
  };
});
vi.mock('../../../utils/useToast', () => ({
  useToast: () => ({ toast: toastMock }),
}));

const ITEM: KnowledgeItem = {
  id: 'a1',
  name: 'handbook.pdf',
  knowledgeItemType: 'document',
  knowledgeBaseId: 'kb-1',
  sizeBytes: 2048,
  usageCount: 1,
  indexed: true,
  tags: [],
  parseConfig: {
    chunk_size: 800,
    overlap: 80,
    param_mode: 'custom',
    chunk_mode: 'length',
    max_chunk_size: 2000,
    index_size: 1024,
    chunk_condition: 'length',
    chunk_length_threshold: 1200,
    processing_mode: 'chunk',
    pdf_enhanced_parsing: true,
  },
};

function renderPage() {
  return render(
    <TestProviders>
      <KnowledgeItemRetrainPage />
    </TestProviders>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  dataMocks.getKnowledgeItem.mockResolvedValue(ITEM);
});

describe('KnowledgeItemRetrainPage', { tags: ['unit'] }, () => {
  it('renders a standalone page (not a modal) prefilled from the saved snapshot', async () => {
    renderPage();
    expect(await screen.findByTestId('reindex-params')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('reindex-maxChunkSize')).toHaveValue(2000);
    expect(screen.getByTestId('reindex-chunkLengthThreshold')).toHaveValue(1200);
  });

  it('submits every index parameter and returns to the chunk detail page', async () => {
    renderPage();
    await screen.findByTestId('reindex-params');
    fireEvent.change(screen.getByTestId('reindex-maxChunkSize'), {
      target: { value: '1200' },
    });
    fireEvent.click(screen.getByTestId('reindex-next'));
    await waitFor(() =>
      expect(dataMocks.previewKnowledgeItemParse).toHaveBeenCalledWith(
        'a1',
        expect.objectContaining({ maxChunkSize: 1200, indexSize: 1024 }),
      ),
    );
    fireEvent.click(screen.getByTestId('reindex-next'));
    expect(screen.getByTestId('reindex-confirm')).toBeTruthy();
    fireEvent.click(screen.getByTestId('reindex-submit'));

    await waitFor(() =>
      expect(dataMocks.indexKnowledgeItem).toHaveBeenCalledWith(
        'a1',
        expect.objectContaining({
          paramMode: 'custom',
          chunkMode: 'length',
          maxChunkSize: 1200,
          indexSize: 1024,
          chunkCondition: 'length',
          chunkLengthThreshold: 1200,
          processingMode: 'chunk',
          pdfEnhancedParsing: true,
        }),
      ),
    );
    await waitFor(() =>
      expect(navMock).toHaveBeenCalledWith('/knowledge-items/a1'),
    );
  });

  it('returns to the chunk detail page from the page back button', async () => {
    renderPage();
    await screen.findByTestId('reindex-params');
    fireEvent.click(screen.getByRole('button', { name: /返回/ }));
    expect(navMock).toHaveBeenCalledWith('/knowledge-items/a1');
  });
});
