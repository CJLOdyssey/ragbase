/**
 * DataTable —— 带项目特定样式的 antd Table 包装器。
 *
 * OCP：新列表页传入列配置 —— 外壳永不改动。
 * ISP：单元格通过 `renderCell` 委托渲染，因此功能特定的
 * 内容（进度条、菜单）不会泄漏到外壳中。
 */
import { ConfigProvider, Table } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { ReactNode } from 'react';

export interface DataTableColumn {
  /** 唯一 key；也是传给 onSort 的值。 */
  key: string;
  /** 已翻译的表头文本 —— 或自定义节点（例如全选复选框）。 */
  header: string | ReactNode;
  /** CSS grid track，例如 '84px' | 'minmax(160px,1.5fr)'。默认 '1fr'。 */
  width?: string;
  sortable?: boolean;
  /** 表头和单元格内容居中。 */
  center?: boolean;
}

/**
 * 将 CSS grid track 解析为 antd 兼容的宽度。
 * '84px' → 84，'minmax(160px,1.5fr)' → 160，'1fr' → undefined，'4fr' → undefined。
 */
function parseWidth(width?: string): number | undefined {
  if (!width) return undefined;
  const pxMatch = width.match(/^(\d+)px$/);
  if (pxMatch) return Number(pxMatch[1]);
  const minmaxMatch = width.match(/minmax\((\d+)px/);
  if (minmaxMatch) return Number(minmaxMatch[1]);
  // antd Table 不支持 fr 单位，返回 undefined 以使用默认值
  return undefined;
}

interface DataTableProps<T> {
  rows: T[];
  columns: DataTableColumn[];
  rowKey: (row: T) => string;
  renderCell: (row: T, col: DataTableColumn, colIndex: number) => ReactNode;
  onRowClick?: (row: T) => void;
  rowTestId?: (row: T) => string;
  sortField?: string | null;
  sortDir?: 'asc' | 'desc';
  onSort?: (field: string) => void;
  /** rows 为空时渲染。 */
  emptyState?: ReactNode;
  /** 外层容器的附加 className。 */
  className?: string;
  /** 超过 50 行时启用虚拟滚动的视口高度。 */
  virtualScrollHeight?: number;
}

export default function DataTable<T>({
  rows,
  columns,
  rowKey,
  renderCell,
  onRowClick,
  rowTestId,
  sortField,
  sortDir,
  onSort,
  emptyState,
  className,
  virtualScrollHeight = 520,
}: DataTableProps<T>) {
  const antdColumns: ColumnsType<T> = columns.map((col, i) => ({
    title: col.header,
    key: col.key,
    width: parseWidth(col.width),
    align: col.center ? 'center' : undefined,
    sorter: col.sortable,
    sortOrder:
      col.sortable && sortField === col.key
        ? sortDir === 'asc'
          ? 'ascend'
          : 'descend'
        : undefined,
    render: (_value: unknown, record: T) => (
      <div className="min-w-0">{renderCell(record, col, i)}</div>
    ),
  }));

  return (
    <ConfigProvider
      theme={{
        token: {
          colorBgContainer: 'var(--color-surface-raised)',
          colorBorderSecondary: 'var(--color-border-subtle)',
          colorText: 'var(--color-text-primary)',
          colorTextSecondary: 'var(--color-text-secondary)',
        },
        components: {
          Table: {
            headerBg: 'color-mix(in srgb, var(--color-surface-hover) 40%, transparent)',
            headerColor: 'var(--color-text-tertiary)',
            rowHoverBg: 'color-mix(in srgb, var(--color-accent) 4%, transparent)',
            borderColor: 'var(--color-border-subtle)',
            cellPaddingBlock: 0,
            cellPaddingInline: 18,
            headerBorderRadius: 14,
          },
        },
      }}
    >
      <div className="overflow-x-auto">
        <Table<T>
          className={className}
          columns={antdColumns}
          dataSource={rows}
          rowKey={rowKey}
          pagination={false}
          virtual={rows.length > 50}
          scroll={rows.length > 50 ? { y: virtualScrollHeight } : undefined}
          size="small"
          // 移动端：表格按内容最窄宽度渲染，由外层容器横向滚动
          // （antd scroll prop 会复制表头导致文本重复，改用 CSS 方案）
          style={{ minWidth: 'max-content' }}
          onChange={(_pagination, _filters, sorter) => {
            if (!onSort) return;
            const s = Array.isArray(sorter) ? sorter[0] : sorter;
            if (s?.columnKey != null && s.order) {
              onSort(String(s.columnKey));
            }
          }}
        onRow={(record) => ({
          onClick: () => onRowClick?.(record),
          'data-testid': rowTestId?.(record),
        })}
        locale={{
          emptyText: emptyState ?? undefined,
        }}
        />
      </div>
    </ConfigProvider>
  );
}
