import { TestProviders } from '../../../test/setup';
import type { KnowledgeItem } from '../../../types/knowledgeItems';
import KnowledgeItemsTable from '../KnowledgeItemsTable';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const mockKnowledgeItems: KnowledgeItem[] = [
  {
    id: '1',
    name: 'brand.md',
    knowledgeItemType: 'document',
    sizeBytes: 2048,
    usageCount: 1,
    indexed: false,
  },
];

const handlers = {
  onPreview: vi.fn(),
  onChunks: vi.fn(),
  onRename: vi.fn(),
  onDelete: vi.fn(),
  onIndex: vi.fn(),
  onRetry: vi.fn(),
};

describe('KnowledgeItemsTable alignment', { tags: ['unit'] }, () => {
  it('table header 操作 renders in antd table', () => {
    render(
      <TestProviders>
        <KnowledgeItemsTable
          knowledgeItems={mockKnowledgeItems}
          indexing={[]}
          progressMap={{}}
          {...handlers}
        />
      </TestProviders>,
    );
    const header = screen.getByText('操作');
    expect(header).toBeInTheDocument();
    const rowActions = document.querySelector(
      '[data-testid="knowledge_item-item-1"]',
    );
    expect(rowActions).toBeInTheDocument();
  });

  it('grid bottom bar actions baseline 36px and ml-auto icon', async () => {
    const { default: KnowledgeItemsGrid } = await import('../KnowledgeItemsGrid');
    const { container } = render(
      <TestProviders>
        <KnowledgeItemsGrid
          knowledgeItems={mockKnowledgeItems}
          indexing={[]}
          progressMap={{}}
          {...handlers}
        />
      </TestProviders>,
    );
    const bottomBar = container.querySelector(
      '[data-testid="knowledge_item-item-1"] .flex.items-center.gap-1\\.5.pt-3',
    );
    // 回退：按结构查询
    const bar = document.querySelector(
      '[data-testid="knowledge_item-item-1"] > div:last-child',
    );
    expect(bar?.className).toContain('pt-3');
    expect(bar?.className).toContain('border-t');
    expect(bar?.className).toContain('gap-1.5');
    // 检查 36px 触达按钮是否存在
    const buttons = document.querySelectorAll(
      '[data-testid="knowledge_item-item-1"] button.h-9',
    );
    expect(buttons.length).toBeGreaterThan(0);
    // ml-auto 图标容器
    const mlAuto = document.querySelector(
      '[data-testid="knowledge_item-item-1"] .ml-auto',
    );
    expect(mlAuto).toBeInTheDocument();
    // 抑制未使用告警
    void bottomBar;
  });
});
