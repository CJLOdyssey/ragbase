import type { KnowledgeItem } from '../../../types/knowledgeItems';
import KnowledgeItemsTable from '../KnowledgeItemsTable';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'zh-CN' },
  }),
}));

const DOC: KnowledgeItem = {
  id: 'a-1',
  name: '报告.pdf',
  knowledgeItemType: 'document',
  sizeBytes: 1024,
  usageCount: 0,
  indexed: false,
  knowledgeBaseId: 'kb-1',
};

const INDEXED_DOC: KnowledgeItem = {
  ...DOC,
  id: 'a-2',
  name: '已索引.md',
  indexed: true,
  chunkCount: 3,
};

function renderFastGptTable(items: KnowledgeItem[] = [DOC]) {
  const onDownload = vi.fn();
  const onRename = vi.fn();
  const onDelete = vi.fn();
  const onIndex = vi.fn();
  const onChunks = vi.fn();
  render(
    <KnowledgeItemsTable
      knowledgeItems={items}
      variant="fastgpt"
      indexing={[]}
      progressMap={{}}
      onPreview={vi.fn()}
      onChunks={onChunks}
      onRename={onRename}
      onDelete={onDelete}
      onDownload={onDownload}
      onIndex={onIndex}
      onRetry={vi.fn()}
    />,
  );
  return { onDownload, onRename, onDelete, onIndex, onChunks };
}

describe('KnowledgeItemsTable fastgpt 更多菜单', () => {
  it('待索引文档展示建立索引/重命名/下载/删除', () => {
    renderFastGptTable();
    fireEvent.click(screen.getByTestId('more-a-1'));

    expect(screen.getByTestId('index-menu-a-1')).toBeInTheDocument();
    expect(screen.getByTestId('rename-a-1')).toBeInTheDocument();
    expect(screen.getByTestId('download-a-1')).toBeInTheDocument();
    expect(screen.getByTestId('delete-a-1')).toBeInTheDocument();
    expect(screen.queryByTestId('chunks-menu-a-1')).not.toBeInTheDocument();
    expect(screen.queryByTestId('retry-menu-a-1')).not.toBeInTheDocument();

    expect(screen.queryByTestId('move-a-1')).not.toBeInTheDocument();
    expect(screen.queryByTestId('permission-a-1')).not.toBeInTheDocument();
    expect(screen.queryByTestId('tag-settings-a-1')).not.toBeInTheDocument();
    expect(screen.queryByTestId('assign-menu-a-1')).not.toBeInTheDocument();
  });

  it('已索引文档展示分块预览', () => {
    renderFastGptTable([INDEXED_DOC]);
    fireEvent.click(screen.getByTestId('more-a-2'));

    expect(screen.getByTestId('chunks-menu-a-2')).toBeInTheDocument();
    expect(screen.queryByTestId('index-menu-a-2')).not.toBeInTheDocument();
  });

  it('建立索引触发回调', () => {
    const { onIndex } = renderFastGptTable();
    fireEvent.click(screen.getByTestId('more-a-1'));
    fireEvent.click(screen.getByTestId('index-menu-a-1'));

    expect(onIndex).toHaveBeenCalledWith('a-1');
  });

  it('下载触发真实下载回调', () => {
    const { onDownload } = renderFastGptTable();
    fireEvent.click(screen.getByTestId('more-a-1'));
    fireEvent.click(screen.getByTestId('download-a-1'));

    expect(onDownload).toHaveBeenCalledWith(DOC);
  });
});
