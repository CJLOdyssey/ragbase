/**
 * DataGrid —— 响应式卡片网格外壳。
 *
 * 视觉基线：auto-fill minmax 卡片，14px 间距（PromptGrid/KnowledgeItemsGrid）。
 * OCP：卡片内容完全通过 renderItem 委托。
 * Fragment key 使 DOM 不产生额外包装层，便于功能测试
 * 直接断言卡片结构。
 */
import { Fragment } from 'react';
import type { ReactNode } from 'react';

interface DataGridProps<T> {
  items: T[];
  itemKey: (item: T) => string;
  renderItem: (item: T) => ReactNode;
  /** 换行前的最小卡片宽度（px）。默认 300。 */
  minCardWidth?: number;
}

export default function DataGrid<T>({
  items,
  itemKey,
  renderItem,
  minCardWidth = 300,
}: DataGridProps<T>) {
  return (
    <div
      className="grid gap-3.5"
      style={{
        gridTemplateColumns: `repeat(auto-fill,minmax(${minCardWidth}px,1fr))`,
      }}
    >
      {items.map((item) => (
        <Fragment key={itemKey(item)}>{renderItem(item)}</Fragment>
      ))}
    </div>
  );
}
