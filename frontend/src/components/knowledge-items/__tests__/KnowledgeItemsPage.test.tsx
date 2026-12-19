import { TestProviders } from '../../../test/setup';
import { Route, Routes } from 'react-router-dom';
import type { KnowledgeItem } from '../../../types/knowledgeItems';
import KnowledgeItemsPage, {
  KnowledgeItemsWorkspace,
} from '../KnowledgeItemsPage';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mocks, kbMocks } = vi.hoisted(() => ({
  mocks: {
    listKnowledgeItems: vi.fn(),
    uploadKnowledgeItem: vi.fn(),
    renameKnowledgeItem: vi.fn(),
    deleteKnowledgeItem: vi.fn(),
    indexKnowledgeItem: vi.fn(),
    getIndexProgress: vi
      .fn()
      .mockResolvedValue({ stage: null, percentage: 0, message: '' }),
    getIndexProgressBatch: vi.fn().mockResolvedValue({}),
    retryIndexKnowledgeItem: vi.fn().mockResolvedValue({ retrying: true }),
    importUrl: vi.fn().mockResolvedValue({
      id: 'a1',
      name: 'x',
      knowledgeItemType: 'document',
      sizeBytes: 100,
      usageCount: 0,
      indexed: false,
    }),
    listKnowledgeItemChunks: vi.fn().mockResolvedValue([]),
    getKnowledgeItemContent: vi
      .fn()
      .mockResolvedValue({ content: 'brand', truncated: false }),
  },
  kbMocks: {
    listKnowledgeBases: vi.fn().mockResolvedValue([]),
    assignKnowledgeItemToKb: vi.fn(),
  },
}));

vi.mock('../../../api/client/knowledgeItems', () => mocks);
vi.mock('../../../api/client/knowledgeBases', () => kbMocks);

const DOC: KnowledgeItem = {
  id: 'a1',
  name: 'brand.md',
  knowledgeItemType: 'document',
  sizeBytes: 2048,
  usageCount: 1,
  indexed: false,
};

const IMG: KnowledgeItem = {
  id: 'a2',
  name: 'cover.png',
  knowledgeItemType: 'image',
  sizeBytes: 524288,
  usageCount: 0,
  indexed: false,
};

function renderPage() {
  return render(
    <TestProviders>
      <KnowledgeItemsPage />
    </TestProviders>,
  );
}

function renderScopedPage() {
  return render(
    <TestProviders>
      <KnowledgeItemsWorkspace scopeKbId="kb-1" scopeKbName="产品知识库" />
    </TestProviders>,
  );
}

function renderScopedDatasetPage() {
  return render(
    <TestProviders initialEntries={['/knowledge-bases/kb-1']}>
      <Routes>
        <Route
          path="/knowledge-bases/:kbId"
          element={
            <KnowledgeItemsWorkspace
              scopeKbId="kb-1"
              scopeKbName="产品知识库"
              datasetView
            />
          }
        />
        <Route
          path="/knowledge-bases/:kbId/import"
          element={<div>导入独立页</div>}
        />
      </Routes>
    </TestProviders>,
  );
}

function makeFile(name: string, type: string, size = 1024): File {
  return new File([new Uint8Array(size)], name, { type });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listKnowledgeItems.mockResolvedValue([]);
  kbMocks.listKnowledgeBases.mockResolvedValue([]);
  mocks.uploadKnowledgeItem.mockResolvedValue({ ...DOC, name: 'brand.md' });
  mocks.renameKnowledgeItem.mockResolvedValue(DOC);
  mocks.deleteKnowledgeItem.mockResolvedValue({ deleted: true });
  mocks.indexKnowledgeItem.mockResolvedValue({ indexed: true, chunks: 3 });
});

describe('KnowledgeItemsPage', { tags: ['unit'] }, () => {
  it('renders empty state when no knowledgeItems', async () => {
    renderPage();
    expect(await screen.findByText('暂无知识条目')).toBeTruthy();
  });

  it('renders knowledge_item list', async () => {
    mocks.listKnowledgeItems.mockResolvedValue([DOC, IMG]);
    renderPage();
    expect(await screen.findByTestId('knowledge_item-item-a1')).toBeTruthy();
    expect(screen.getByTestId('knowledge_item-item-a2')).toBeTruthy();
    expect(screen.getByText('brand.md')).toBeTruthy();
  });

  it('rejects unsupported file type before upload', async () => {
    renderPage();
    await screen.findByText('暂无知识条目');
    const input = screen.getByTestId('knowledge_item-file-input');
    fireEvent.change(input, {
      target: { files: [makeFile('x.exe', 'application/x-msdownload')] },
    });
    expect(await screen.findByText('「x.exe」无法导入，该文件类型不在支持范围内。')).toBeTruthy();
    expect(mocks.uploadKnowledgeItem).not.toHaveBeenCalled();
  });

  it('uploads a valid file and shows success toast', async () => {
    renderPage();
    await screen.findByText('暂无知识条目');
    const input = screen.getByTestId('knowledge_item-file-input');
    const file = makeFile('note.md', 'text/markdown');
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(mocks.uploadKnowledgeItem).toHaveBeenCalledWith(file));
    expect(await screen.findByText('上传成功')).toBeTruthy();
    // 独立页上传的条目尚未归属知识库，不能擅自触发索引。
    expect(mocks.indexKnowledgeItem).not.toHaveBeenCalled();
  });

  it('uploads into a scoped KB and auto-starts indexing', async () => {
    // 归属随上传请求原子完成：返回的条目已带 knowledgeBaseId。
    mocks.uploadKnowledgeItem.mockResolvedValue({
      ...DOC,
      name: 'note.md',
      knowledgeBaseId: 'kb-1',
    });
    renderScopedPage();
    await screen.findByText('暂无知识条目');
    const input = screen.getByTestId('knowledge_item-file-input');
    const file = makeFile('note.md', 'text/markdown');
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() =>
      expect(mocks.uploadKnowledgeItem).toHaveBeenCalledWith(
        file,
        undefined,
        undefined,
        'kb-1',
      ),
    );
    await waitFor(() =>
      expect(mocks.indexKnowledgeItem).toHaveBeenCalledWith('a1'),
    );
    // 不再走「上传后单独归属」的两步请求。
    expect(kbMocks.assignKnowledgeItemToKb).not.toHaveBeenCalled();
  });

  it('全局知识条目页只保留一个导入入口，URL 导入收进更多菜单', async () => {
    renderPage();
    await screen.findByText('暂无知识条目');

    expect(screen.getByTestId('knowledgeItems-global-import-btn')).toHaveTextContent('导入');
    expect(screen.queryByRole('button', { name: 'URL 导入' })).toBeNull();

    fireEvent.click(screen.getByTestId('knowledgeItems-global-import-menu-btn'));
    fireEvent.click(await screen.findByTestId('knowledgeItems-global-import-url'));

    expect(await screen.findByPlaceholderText('https://example.com/document.pdf')).toBeInTheDocument();
  });

  it('单知识库数据集页只保留一个导入按钮，点击默认进入本地导入页', async () => {
    renderScopedDatasetPage();
    const importButton = await screen.findByTestId('knowledgeItems-import-btn');

    expect(importButton).toHaveTextContent('导入');
    expect(screen.queryByText('新建/导入')).toBeNull();
    expect(screen.queryByText('文本数据集')).toBeNull();
    expect(screen.queryByText('图片数据集')).toBeNull();
    expect(screen.queryByText('从 URL 导入')).toBeNull();

    fireEvent.click(importButton);
    expect(await screen.findByText('导入独立页')).toBeInTheDocument();
  });

  it('accepts docx and xlsx like the backend does', async () => {
    renderPage();
    await screen.findByText('暂无知识条目');
    const input = screen.getByTestId('knowledge_item-file-input');
    const docx = makeFile(
      'a.docx',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    fireEvent.change(input, { target: { files: [docx] } });
    await waitFor(() => expect(mocks.uploadKnowledgeItem).toHaveBeenCalledWith(docx));
    const xlsx = makeFile(
      'b.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    fireEvent.change(input, { target: { files: [xlsx] } });
    await waitFor(() => expect(mocks.uploadKnowledgeItem).toHaveBeenCalledWith(xlsx));
  });

  it('accepts legacy doc, xls and ppt formats', async () => {
    renderPage();
    await screen.findByText('暂无知识条目');
    const input = screen.getByTestId('knowledge_item-file-input');
    const legacy = [
      makeFile('a.doc', 'application/msword'),
      makeFile('b.xls', 'application/vnd.ms-excel'),
      makeFile('c.ppt', 'application/vnd.ms-powerpoint'),
    ];
    for (const file of legacy) {
      fireEvent.change(input, { target: { files: [file] } });
      await waitFor(() => expect(mocks.uploadKnowledgeItem).toHaveBeenCalledWith(file));
    }
  });

  it('rejects empty file before upload', async () => {
    renderPage();
    await screen.findByText('暂无知识条目');
    const input = screen.getByTestId('knowledge_item-file-input');
    fireEvent.change(input, {
      target: { files: [makeFile('empty.docx', 'application/octet-stream', 0)] },
    });
    expect(await screen.findByText('「empty.docx」是空文件，无法导入。')).toBeTruthy();
    expect(mocks.uploadKnowledgeItem).not.toHaveBeenCalled();
  });

  it('rejects oversized file', async () => {
    renderPage();
    await screen.findByText('暂无知识条目');
    const input = screen.getByTestId('knowledge_item-file-input');
    fireEvent.change(input, {
      target: {
        files: [makeFile('big.pdf', 'application/pdf', 55 * 1024 * 1024)],
      },
    });
    expect(await screen.findByText('「big.pdf」超出 50 MB 上限，无法上传。')).toBeTruthy();
    expect(mocks.uploadKnowledgeItem).not.toHaveBeenCalled();
  });

  it('deletes knowledge_item after ConfirmDialog confirmation', async () => {
    mocks.listKnowledgeItems.mockResolvedValue([DOC]);
    renderPage();
    await screen.findByTestId('knowledge_item-item-a1');
    fireEvent.click(screen.getByTestId('more-a1'));
    fireEvent.click(await screen.findByTestId('delete-a1'));
    expect(
      await screen.findByText(/确定要删除知识条目 "brand.md" 吗/),
    ).toBeTruthy();
    fireEvent.click(screen.getByText('确定'));
    await waitFor(() => expect(mocks.deleteKnowledgeItem).toHaveBeenCalledWith('a1'));
    expect(await screen.findByText('删除成功')).toBeTruthy();
  });

  it('renames knowledge_item via modal', async () => {
    mocks.listKnowledgeItems.mockResolvedValue([DOC]);
    renderPage();
    await screen.findByTestId('knowledge_item-item-a1');
    fireEvent.click(screen.getByTestId('more-a1'));
    fireEvent.click(await screen.findByTestId('rename-a1'));
    const input = await screen.findByTestId('rename-input');
    expect(input).toHaveValue('brand');
    expect(screen.queryByText('.md')).toBeNull();
    fireEvent.change(input, { target: { value: 'new-name.md' } });
    fireEvent.click(screen.getByText('确认'));
    await waitFor(() =>
      expect(mocks.renameKnowledgeItem).toHaveBeenCalledWith('a1', 'new-name.md'),
    );
  });

  it('preserves multi-segment dotted names without truncating after the first dot', async () => {
    mocks.listKnowledgeItems.mockResolvedValue([DOC]);
    renderPage();
    await screen.findByTestId('knowledge_item-item-a1');
    fireEvent.click(screen.getByTestId('more-a1'));
    fireEvent.click(await screen.findByTestId('rename-a1'));
    const input = await screen.findByTestId('rename-input');
    fireEvent.change(input, { target: { value: 'report.v2' } });
    fireEvent.click(screen.getByText('确认'));
    await waitFor(() =>
      expect(mocks.renameKnowledgeItem).toHaveBeenCalledWith('a1', 'report.v2.md'),
    );
  });

  it('shows only index-start failure toast when upload succeeds but indexing fails', async () => {
    mocks.uploadKnowledgeItem.mockResolvedValue({
      ...DOC,
      name: 'note.md',
      knowledgeBaseId: 'kb-1',
    });
    mocks.indexKnowledgeItem.mockRejectedValue(new Error('embedding unavailable'));
    renderScopedPage();
    await screen.findByText('暂无知识条目');
    fireEvent.change(screen.getByTestId('knowledge_item-file-input'), {
      target: { files: [makeFile('note.md', 'text/markdown')] },
    });
    expect(
      await screen.findByText('上传成功，但索引启动失败，请在列表中手动建立索引'),
    ).toBeTruthy();
    expect(screen.queryByText('上传成功')).toBeNull();
  });

  it('indexes a document knowledge_item', async () => {
    mocks.listKnowledgeItems.mockResolvedValue([DOC]);
    renderPage();
    await screen.findByTestId('knowledge_item-item-a1');
    fireEvent.click(screen.getByTestId('index-a1'));
    await waitFor(() => expect(mocks.indexKnowledgeItem).toHaveBeenCalledWith('a1'));
    expect(await screen.findByText('索引已建立')).toBeTruthy();
  });

  it('polls list until the indexed flag flips, then stops', async () => {
    mocks.listKnowledgeItems.mockResolvedValue([DOC]);
    renderPage();
    await screen.findByTestId('knowledge_item-item-a1');
    vi.useFakeTimers();
    try {
      fireEvent.click(screen.getByTestId('index-a1'));
      await vi.advanceTimersByTimeAsync(0);
      expect(
        within(screen.getByTestId('knowledge_item-item-a1')).getByTestId(
          'status-processing',
        ),
      ).toBeTruthy();

      mocks.listKnowledgeItems.mockResolvedValue([{ ...DOC, indexed: true }]);
      await vi.advanceTimersByTimeAsync(3000);
      expect(mocks.listKnowledgeItems.mock.calls.length).toBeGreaterThan(1);

      const callsAfterIndexed = mocks.listKnowledgeItems.mock.calls.length;
      await vi.advanceTimersByTimeAsync(10000);
      expect(mocks.listKnowledgeItems.mock.calls.length).toBe(callsAfterIndexed);
    } finally {
      vi.useRealTimers();
    }
  });

  it('hides index button for image knowledgeItems', async () => {
    mocks.listKnowledgeItems.mockResolvedValue([IMG]);
    renderPage();
    await screen.findByTestId('knowledge_item-item-a2');
    expect(screen.queryByTestId('index-a2')).toBeNull();
  });

  it('shows uploading state while upload is in flight', async () => {
    mocks.uploadKnowledgeItem.mockReturnValue(new Promise(() => {}));
    renderPage();
    await screen.findByText('暂无知识条目');
    fireEvent.change(screen.getByTestId('knowledge_item-file-input'), {
      target: { files: [makeFile('note.md', 'text/markdown')] },
    });
    expect(await screen.findByText('上传中…')).toBeTruthy();
  });

  it('shows error toast when upload fails', async () => {
    mocks.uploadKnowledgeItem.mockRejectedValue(new Error('boom'));
    renderPage();
    await screen.findByText('暂无知识条目');
    fireEvent.change(screen.getByTestId('knowledge_item-file-input'), {
      target: { files: [makeFile('note.md', 'text/markdown')] },
    });
    expect(await screen.findByText('上传失败')).toBeTruthy();
  });

  it('shows error toast when indexing fails', async () => {
    mocks.listKnowledgeItems.mockResolvedValue([DOC]);
    mocks.indexKnowledgeItem.mockRejectedValue(new Error('boom'));
    renderPage();
    await screen.findByTestId('knowledge_item-item-a1');
    fireEvent.click(screen.getByTestId('index-a1'));
    // 失败提示应展示后端/错误本身的 detail，而不是固定误导为“仅文档可索引”。
    expect(await screen.findByText('boom')).toBeTruthy();
  });

  it('cancels delete dialog without deleting', async () => {
    mocks.listKnowledgeItems.mockResolvedValue([DOC]);
    renderPage();
    await screen.findByTestId('knowledge_item-item-a1');
    fireEvent.click(screen.getByTestId('more-a1'));
    fireEvent.click(await screen.findByTestId('delete-a1'));
    fireEvent.click(screen.getByText('取消'));
    await waitFor(() => expect(mocks.deleteKnowledgeItem).not.toHaveBeenCalled());
    expect(screen.queryByText('确定')).toBeNull();
  });

  it('does not rename when name is empty', async () => {
    mocks.listKnowledgeItems.mockResolvedValue([DOC]);
    renderPage();
    await screen.findByTestId('knowledge_item-item-a1');
    fireEvent.click(screen.getByTestId('more-a1'));
    fireEvent.click(await screen.findByTestId('rename-a1'));
    const input = await screen.findByTestId('rename-input');
    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.click(screen.getByText('确认'));
    await waitFor(() => expect(mocks.renameKnowledgeItem).not.toHaveBeenCalled());
  });

  it('formats sizes in MB and B units', async () => {
    mocks.listKnowledgeItems.mockResolvedValue([
      { ...IMG, sizeBytes: 5 * 1024 * 1024 },
      { ...DOC, id: 'a3', name: 'tiny.txt', sizeBytes: 500 },
    ]);
    renderPage();
    await screen.findByTestId('knowledge_item-item-a2');
    expect(screen.getAllByText(/5\.0 MB/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/500 B/).length).toBeGreaterThan(0);
  });

  it('shows indexed badge for indexed knowledgeItems', async () => {
    mocks.listKnowledgeItems.mockResolvedValue([{ ...DOC, indexed: true }]);
    renderPage();
    const item = await screen.findByTestId('knowledge_item-item-a1');
    expect(within(item).getByTestId('status-indexed')).toBeTruthy();
    expect(screen.queryByTestId('index-a1')).toBeNull();
  });

  it('filters by knowledge base: all / unassigned / specific kb', async () => {
    kbMocks.listKnowledgeBases.mockResolvedValue([
      { id: 'kb-1', name: '产品库' },
    ]);
    mocks.listKnowledgeItems.mockResolvedValue([
      { ...DOC, id: 'a1', name: 'assigned.md', knowledgeBaseId: 'kb-1' },
      { ...DOC, id: 'a3', name: 'loose.txt' },
    ]);
    renderPage();
    expect(await screen.findByTestId('knowledge_item-item-a1')).toBeTruthy();
    expect(screen.getByTestId('knowledge_item-item-a3')).toBeTruthy();

    // 未分配 → 仅剩无库知识条目
    fireEvent.change(screen.getByTestId('filter-kb'), {
      target: { value: 'unassigned' },
    });
    await waitFor(() =>
      expect(screen.queryByTestId('knowledge_item-item-a1')).toBeNull(),
    );
    expect(screen.getByTestId('knowledge_item-item-a3')).toBeTruthy();

    // 具体知识库 → 仅剩该库知识条目，chip 显示库名
    fireEvent.change(screen.getByTestId('filter-kb'), {
      target: { value: 'kb-1' },
    });
    await waitFor(() =>
      expect(screen.queryByTestId('knowledge_item-item-a3')).toBeNull(),
    );
    expect(screen.getByTestId('knowledge_item-item-a1')).toBeTruthy();
    expect(screen.getAllByText('产品库').length).toBeGreaterThan(0);

    // 清除筛选 → 恢复全部
    fireEvent.click(screen.getByTestId('clear-kb-filter'));
    await waitFor(() => {
      expect(screen.getByTestId('knowledge_item-item-a1')).toBeTruthy();
      expect(screen.getByTestId('knowledge_item-item-a3')).toBeTruthy();
    });
  });

  it('shows failed badge for an knowledge_item with persisted indexError', async () => {
    mocks.listKnowledgeItems.mockResolvedValue([
      { ...DOC, indexError: 'startxref not found' },
    ]);
    renderPage();
    const item = await screen.findByTestId('knowledge_item-item-a1');
    expect(within(item).getByTestId('status-failed')).toBeTruthy();
  });

  it('opens the detail page instead of the preview dialog on item click', async () => {
    mocks.listKnowledgeItems.mockResolvedValue([
      {
        ...DOC,
        indexError: '嵌入模型「BAAI/bge-m3」不可用，请在模型管理中启用后重试',
      },
    ]);
    renderPage();
    fireEvent.click(await screen.findByTestId('knowledge_item-item-a1'));
    // 点击文件现在跳转到独立详情页，不再打开预览弹窗：
    // 原弹窗里的「索引失败 / BAAI/bge-m3」alert 不应再出现在列表页。
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('banner click enters unassigned filter with chip', async () => {
    mocks.listKnowledgeItems.mockResolvedValue([
      { ...DOC, id: 'a1', name: 'assigned.md', knowledgeBaseId: 'kb-1' },
      { ...DOC, id: 'a3', name: 'loose.txt' },
    ]);
    renderPage();
    await screen.findByTestId('knowledge_item-item-a1');
    fireEvent.click(screen.getByTestId('knowledgeItems-uncategorized-banner'));
    // 仅保留未分配知识条目，chip 显示「未分类」
    await waitFor(() =>
      expect(screen.queryByTestId('knowledge_item-item-a1')).toBeNull(),
    );
    expect(screen.getByTestId('knowledge_item-item-a3')).toBeTruthy();
    expect(screen.getAllByText('未分类').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByTestId('clear-kb-filter'));
    await waitFor(() =>
      expect(screen.getByTestId('knowledge_item-item-a1')).toBeTruthy(),
    );
  });
});
