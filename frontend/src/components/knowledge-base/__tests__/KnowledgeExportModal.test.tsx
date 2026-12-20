import {
  createKnowledgeExport,
  getKnowledgeExport,
  listKnowledgeExports,
  type ExportJob,
} from '../../../data/knowledge_transfer';
import KnowledgeExportModal from '../KnowledgeExportModal';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '../../../utils/useToast';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { KnowledgeBase } from '../../../data/knowledge_bases';

vi.mock('../../../data/knowledge_transfer', () => ({
  listKnowledgeExports: vi.fn(),
  createKnowledgeExport: vi.fn(),
  getKnowledgeExport: vi.fn(),
  cancelKnowledgeExport: vi.fn(),
  deleteKnowledgeExport: vi.fn(),
  downloadKnowledgeExport: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'zh-CN', changeLanguage: vi.fn() },
  }),
}));

const kb = { id: 'kb-1', name: '产品知识库', description: '', embedModel: 'bge-m3' } as KnowledgeBase;

function makeJob(overrides: Partial<ExportJob> = {}): ExportJob {
  return {
    id: 'job-1',
    knowledgeBaseId: 'kb-1',
    preset: 'archive',
    status: 'ready',
    options: {},
    progress: { stage: 'ready', percentage: 100, message: '' },
    counts: { items: 3, chunks: 8, assets: 1 },
    hasArtifact: true,
    error: null,
    createdAt: '2026-12-19T00:00:00Z',
    updatedAt: '2026-12-19T00:00:00Z',
    ...overrides,
  } as ExportJob;
}

function renderModal() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <KnowledgeExportModal open kb={kb} onClose={() => {}} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('KnowledgeExportModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders history and creates a full archive export with options', async () => {
    vi.mocked(listKnowledgeExports).mockResolvedValue([makeJob()]);
    vi.mocked(createKnowledgeExport).mockResolvedValue(makeJob({ id: 'job-2', status: 'queued', hasArtifact: false }));
    vi.mocked(getKnowledgeExport).mockResolvedValue(makeJob({ id: 'job-2', status: 'ready' }));
    const user = userEvent.setup();
    renderModal();

    expect(await screen.findByText('kb.transfer.presetArchive')).toBeInTheDocument();
    expect(await screen.findByText('kb.transfer.status.ready')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'kb.transfer.startExport' }));

    await waitFor(() => {
      expect(createKnowledgeExport).toHaveBeenCalledWith({
        knowledgeBaseId: 'kb-1',
        preset: 'archive',
        options: {
          includeOriginals: true,
          includeDisabledChunks: true,
          includeQA: true,
          includeFailedItems: false,
        },
      });
    });
  });
});
