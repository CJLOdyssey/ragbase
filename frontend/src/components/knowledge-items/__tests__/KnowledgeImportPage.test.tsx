import { TestProviders } from '../../../test/setup';
import { fireEvent, render, screen } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import KnowledgeImportPage from '../import-page/KnowledgeImportPage';

const kb = {
  id: 'kb-1',
  name: '数据仓库与数据挖掘',
  description: '教材配套知识库',
  parserConfig: {
    chunk_size: 512,
    overlap: 64,
    pdf_enhanced_parsing: false,
    processing_mode: 'chunk',
    chunk_condition: 'length',
    chunk_length_threshold: 1000,
  },
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-02T00:00:00Z',
};

vi.mock('@/data/knowledge_bases', () => ({
  getKnowledgeBase: vi.fn(() => Promise.resolve(kb)),
  listKnowledgeBases: vi.fn(() => Promise.resolve([kb])),
  assignKnowledgeItemToKb: vi.fn(() => Promise.resolve(undefined)),
  updateKbParserConfig: vi.fn(() => Promise.resolve({})),
}));

vi.mock('@/data/knowledge_items', () => ({
  uploadKnowledgeItem: vi.fn(),
  deleteKnowledgeItem: vi.fn(() => Promise.resolve()),
  previewKnowledgeItemParse: vi.fn(),
  indexKnowledgeItem: vi.fn(),
  getIndexProgressBatch: vi.fn(() => Promise.resolve({})),
  getKnowledgeItem: vi.fn(() => Promise.resolve({ id: 'ki-1' })),
  listKnowledgeItems: vi.fn(() => Promise.resolve([])),
}));

function renderPage(path = '/knowledge-bases/kb-1/import') {
  return render(
    <TestProviders initialEntries={[path]}>
      <Routes>
        <Route
          path="/knowledge-bases/:kbId/import"
          element={<KnowledgeImportPage />}
        />
        <Route
          path="/knowledge-bases/:kbId"
          element={<div>数据集页面</div>}
        />
        <Route path="/knowledge-bases" element={<div>知识库列表</div>} />
      </Routes>
    </TestProviders>,
  );
}

beforeEach(() => {
  sessionStorage.clear();
  vi.clearAllMocks();
});

describe('文件导入独立页', () => {
  it('渲染面包屑（知识库名 + 文件导入）与四步向导主体', async () => {
    renderPage();

    expect(await screen.findByTestId('kb-import-page')).toBeInTheDocument();
    expect(screen.getAllByText('数据仓库与数据挖掘').length).toBeGreaterThan(0);
    expect(screen.getByText('文件导入')).toBeInTheDocument();
    expect(screen.getByTestId('wizard-page')).toBeInTheDocument();
    expect(screen.getByTestId('wizard-steps')).toBeInTheDocument();
  });

  it('点「返回数据集」回到该知识库的数据集页', async () => {
    renderPage();
    await screen.findByTestId('kb-import-page');

    fireEvent.click(screen.getByRole('button', { name: '返回数据集' }));
    expect(await screen.findByText('数据集页面')).toBeInTheDocument();
  });

});
