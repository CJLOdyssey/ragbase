import { TestProviders } from '../../../test/setup';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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

const { apiMocks } = vi.hoisted(() => ({
  apiMocks: {
    uploadKnowledgeItem: vi.fn(),
    deleteKnowledgeItem: vi.fn(() => Promise.resolve()),
    previewKnowledgeItemParse: vi.fn(),
    indexKnowledgeItem: vi.fn(),
    getIndexProgressBatch: vi.fn(() => Promise.resolve({})),
    getKnowledgeItem: vi.fn(() => Promise.resolve({ id: 'ki-1' })),
    listKnowledgeItems: vi.fn(() => Promise.resolve([])),
    importUrl: vi.fn(),
  },
}));

vi.mock('@/data/knowledge_items', () => apiMocks);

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
          element={<div>知识条目页面</div>}
        />
        <Route path="/knowledge-bases" element={<div>知识库列表</div>} />
      </Routes>
    </TestProviders>,
  );
}

beforeEach(() => {
  sessionStorage.clear();
  vi.clearAllMocks();
  apiMocks.importUrl.mockResolvedValue({
    id: 'ki-url',
    name: '示例文档',
    knowledgeItemType: 'document',
    knowledgeBaseId: 'kb-1',
    sizeBytes: 1024,
    usageCount: 0,
    indexed: false,
  });
  apiMocks.indexKnowledgeItem.mockResolvedValue({ indexed: true, chunks: 1 });
});

describe('文件导入独立页', () => {
  it('不渲染面包屑与「返回知识条目」，直接展示四步向导主体', async () => {
    renderPage();

    expect(await screen.findByTestId('kb-import-page')).toBeInTheDocument();
    expect(screen.queryByText('文件导入')).toBeNull();
    expect(screen.queryByRole('button', { name: '返回知识条目' })).toBeNull();
    expect(screen.getByTestId('wizard-page')).toBeInTheDocument();
    expect(screen.getByTestId('wizard-steps')).toBeInTheDocument();
  });

  it('点「退出」回到该知识库的列表页', async () => {
    renderPage();
    await screen.findByTestId('kb-import-page');

    fireEvent.click(screen.getByRole('button', { name: /退出/ }));
    expect(await screen.findByText('知识条目页面')).toBeInTheDocument();
  });

  it('默认进入本地文件来源，并可切换到 URL 导入', async () => {
    renderPage();
    await screen.findByTestId('kb-import-page');

    expect(screen.getByTestId('import-source-local')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByTestId('wizard-page')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('import-source-url'));
    expect(screen.getByTestId('url-import-panel')).toBeInTheDocument();
    expect(screen.queryByTestId('wizard-page')).toBeNull();
    expect(screen.getByTestId('import-source-url')).toHaveAttribute(
      'aria-selected',
      'true',
    );

    fireEvent.click(screen.getByTestId('import-source-local'));
    expect(screen.getByTestId('wizard-page')).toBeInTheDocument();
  });

  it('URL 导入提交到当前知识库并启动索引，完成后回到列表页', async () => {
    renderPage();
    await screen.findByTestId('kb-import-page');
    fireEvent.click(screen.getByTestId('import-source-url'));

    fireEvent.change(screen.getByTestId('url-import-url-input'), {
      target: { value: ' https://example.com/doc.pdf ' },
    });
    fireEvent.change(screen.getByTestId('url-import-name-input'), {
      target: { value: ' 示例文档 ' },
    });
    fireEvent.click(screen.getByTestId('url-import-submit'));

    await waitFor(() =>
      expect(apiMocks.importUrl).toHaveBeenCalledWith(
        'https://example.com/doc.pdf',
        '示例文档',
        'kb-1',
      ),
    );
    await waitFor(() =>
      expect(apiMocks.indexKnowledgeItem).toHaveBeenCalledWith('ki-url'),
    );
    expect(await screen.findByText('知识条目页面')).toBeInTheDocument();
  });

  it('URL 导入拒绝非 http/https 链接且不发起请求', async () => {
    renderPage();
    await screen.findByTestId('kb-import-page');
    fireEvent.click(screen.getByTestId('import-source-url'));

    fireEvent.change(screen.getByTestId('url-import-url-input'), {
      target: { value: 'ftp://example.com/doc.pdf' },
    });
    fireEvent.click(screen.getByTestId('url-import-submit'));

    expect(await screen.findByText('请输入合法的 http/https 链接')).toBeInTheDocument();
    expect(apiMocks.importUrl).not.toHaveBeenCalled();
  });
});
