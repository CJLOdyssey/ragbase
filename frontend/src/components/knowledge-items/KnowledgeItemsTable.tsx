import { useMemo, useRef, useState } from 'react';
import { DataTable, type DataTableColumn } from '../shared/list';
import { useRowMenu } from '../shared/list/useRowMenu';
import {
  Braces,
  MoreHorizontal,
  RotateCcw,
  Search,
} from '@/components/icons/modules';
import { useTranslation } from 'react-i18next';
import type { KnowledgeItem } from '../../types/knowledgeItems';
import type { KnowledgeBase } from '@/data/knowledge_bases';
import type { IndexProgress } from '@/data/knowledge_items';
import KnowledgeFileIcon from './KnowledgeFileIcon';
import KnowledgeItemActionsMenu from './KnowledgeItemActionsMenu';
import KnowledgeItemsDatasetTable from './KnowledgeItemsDatasetTable';
import { ActionButton, ExtBadge, StatusPill } from './KnowledgeItemBadges';
import {
  getExt,
  getKnowledgeItemStatus,
  type IndexingEntry,
  type KnowledgeItemStatus,
} from './knowledgeItemUtils';
import { useIsMobile } from '../../hooks/useMediaQuery';

/** 数据集视图行菜单的可用动作；独立函数避免把多个条件堆进渲染闭包。 */
function getDatasetMenuCapabilities(
  knowledge_item: KnowledgeItem,
  status: KnowledgeItemStatus,
  isIndexingActive: boolean,
): { showIndex: boolean; showRetry: boolean; showChunks: boolean } {
  if (knowledge_item.knowledgeItemType !== 'document') {
    return { showIndex: false, showRetry: false, showChunks: false };
  }
  return {
    showIndex:
      !knowledge_item.indexed &&
      status !== 'processing' &&
      status !== 'failed' &&
      !isIndexingActive,
    showRetry: status === 'failed',
    showChunks:
      knowledge_item.indexed || (knowledge_item.chunkCount ?? 0) > 0,
  };
}

interface KnowledgeItemsTableProps {
  knowledgeItems: KnowledgeItem[];
  indexing: IndexingEntry[];
  progressMap: Record<string, IndexProgress>;
  sortField?: string | null;
  sortDir?: 'asc' | 'desc';
  onSort?: (field: string) => void;
  onPreview: (knowledge_item: KnowledgeItem) => void;
  onChunks: (knowledge_item: KnowledgeItem) => void;
  onRename: (knowledge_item: KnowledgeItem) => void;
  onTags?: (knowledge_item: KnowledgeItem) => void;
  onDelete: (knowledge_item: KnowledgeItem) => void;
  onDownload?: (knowledge_item: KnowledgeItem) => void;
  onIndex: (id: string) => void;
  onRetry: (id: string) => void;
  /** 知识库清单 + 归属动作 — 行菜单「分配知识库」子模式使用 */
  kbs?: KnowledgeBase[];
  onAssign?: (knowledgeItemId: string, kbId: string) => void;
  /** dataset：数据集视图的扁平文件表（处理模式/分块数/状态）。 */
  variant?: 'default' | 'dataset';
  /** dataset 视图空态文案（保留表头，表格区域显示虚线圆空态）。 */
  emptyMessage?: string;
}

function formatUpdatedAt(v?: string | null): string {
  if (!v) return '—';
  try {
    const d = new Date(v);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${y}-${m}-${day} ${hh}:${mm}`;
  } catch {
    return '—';
  }
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** 知识库归属单元格 — 已分配显示库名，未分配显示警示色「未分类」。 */
function KbCell({
  kbId,
  kbNameById,
}: {
  kbId?: string | null;
  kbNameById: Map<string, string>;
}) {
  const { t } = useTranslation();
  const kbName = kbId ? (kbNameById.get(kbId) ?? kbId) : null;
  return (
    <CellCenter>
      {kbName ? (
        <span
          className="truncate text-xs text-[var(--color-text-secondary)]"
          title={kbName}
        >
          {kbName}
        </span>
      ) : (
        <span
          className="text-xs text-[var(--color-warning)]"
          title={t('knowledgeItems.uncategorized.filterChip')}
        >
          {t('knowledgeItems.uncategorized.filterChip')}
        </span>
      )}
    </CellCenter>
  );
}

/** 居中单元格容器，与 knowledgeItems 的视觉基线保持一致。 */
function CellCenter({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-center text-center min-w-0">
      {children}
    </div>
  );
}

export default function KnowledgeItemsTable({
  knowledgeItems,
  indexing,
  progressMap,
  sortField,
  sortDir,
  onSort,
  onPreview,
  onChunks,
  onRename,
  onTags,
  onDelete,
  onDownload,
  onIndex,
  onRetry,
  kbs = [],
  onAssign,
  variant = 'default',
  emptyMessage,
}: KnowledgeItemsTableProps) {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const menuRef = useRef<HTMLDivElement>(null);

  // 与提示词/管理列表共用的行菜单状态机（DIP）。
  const menu = useRowMenu({ menuRef });
  const openId = menu.openId;

  // 行菜单子模式：actions（默认）| assign（列出可分配的知识库）。
  // openId 切换即重置，不污染通用 useRowMenu。
  const [assignModeId, setAssignModeId] = useState<string | null>(null);
  const menuMode = openId && assignModeId === openId ? 'assign' : 'actions';
  const resetMenuMode = () => setAssignModeId(null);

  const menuItemClass =
    'flex w-full items-center gap-2.5 rounded-sm px-2.5 py-2 text-left text-sm leading-5 text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-primary)]';

  const kbNameById = useMemo(
    () => new Map(kbs.map((k) => [k.id, k.name])),
    [kbs],
  );

  const columns: DataTableColumn[] = [];
  columns.push(
    {
      key: 'name',
      header:
        variant === 'dataset'
          ? t('knowledgeItems.dataset.name', { defaultValue: '名称' })
          : t('knowledgeItems.table.fileName'),
      width:
        variant === 'dataset' ? 'minmax(180px,1.8fr)' : 'minmax(160px,1.5fr)',
      sortable: true,
    },
    ...(variant === 'dataset'
      ? ([
          {
            key: 'mode',
            header: t('knowledgeItems.dataset.mode', {
              defaultValue: '处理模式',
            }),
            width: 'minmax(76px,0.6fr)',
            center: true,
          },
          {
            key: 'chunks',
            header: t('knowledgeItems.dataset.volume', {
              defaultValue: '数据量',
            }),
            width: 'minmax(72px,0.55fr)',
            sortable: true,
            center: true,
          },
          {
            key: 'updated',
            header: t('knowledgeItems.dataset.updated', {
              defaultValue: '创建/更新时间',
            }),
            width: 'minmax(128px,1fr)',
            sortable: true,
            center: true,
          },
          {
            key: 'status',
            header: t('knowledgeItems.table.status'),
            width: 'minmax(80px,0.7fr)',
            sortable: true,
            center: true,
          },
        ] as DataTableColumn[])
      : ([
          {
            key: 'kb',
            header: t('knowledgeItems.table.kb'),
            width: 'minmax(96px,1fr)',
            center: true,
          },
          {
            key: 'format',
            header: t('knowledgeItems.table.format'),
            width: 'minmax(72px,1fr)',
            sortable: true,
            center: true,
          },
          {
            key: 'size',
            header: t('knowledgeItems.table.size'),
            width: 'minmax(80px,1fr)',
            sortable: true,
            center: true,
          },
          {
            key: 'status',
            header: t('knowledgeItems.table.status'),
            width: 'minmax(96px,1fr)',
            sortable: true,
            center: true,
          },
          {
            key: 'chunks',
            header: t('knowledgeItems.table.chunks'),
            width: 'minmax(76px,1fr)',
            sortable: true,
            center: true,
          },
          {
            key: 'updated',
            header: t('knowledgeItems.table.updated'),
            width: 'minmax(132px,1.2fr)',
            sortable: true,
            center: true,
          },
        ] as DataTableColumn[])),
    {
      key: 'actions',
      header: variant === 'dataset' ? '' : t('knowledgeItems.table.actions'),
      width: variant === 'dataset' ? '36px' : 'minmax(96px,1fr)',
      center: true,
    },
  );

  const renderActionsCell = (
    knowledge_item: KnowledgeItem,
  ): React.ReactNode => {
    const status = getKnowledgeItemStatus(
      knowledge_item,
      indexing,
      progressMap[knowledge_item.id],
    );
    const isIndexingActive = indexing.some(
      (i) => i.id === knowledge_item.id && i.deadline > Date.now(),
    );
    const menuCaps = getDatasetMenuCapabilities(
      knowledge_item,
      status,
      isIndexingActive,
    );
    const datasetCaps =
      variant === 'dataset'
        ? menuCaps
        : { showIndex: false, showRetry: false, showChunks: false };
    return (
      <div
        className="flex items-center gap-1 justify-center relative"
        onClick={(e) => e.stopPropagation()}
      >
        {variant !== 'dataset' &&
          knowledge_item.knowledgeItemType === 'document' &&
          !knowledge_item.indexed && (
            <ActionButton
              title={t('knowledgeItems.action.index')}
              hoverVar="--color-accent"
              onClick={() => onIndex(knowledge_item.id)}
              disabled={isIndexingActive}
              data-testid={`index-${knowledge_item.id}`}
            >
              <Search size={12} />
            </ActionButton>
          )}
        {variant !== 'dataset' &&
          knowledge_item.knowledgeItemType === 'document' &&
          status === 'failed' && (
            <ActionButton
              title={t('knowledgeItems.action.retry')}
              hoverVar="--color-accent-soft"
              onClick={() => onRetry(knowledge_item.id)}
              data-testid={`retry-${knowledge_item.id}`}
            >
              <RotateCcw size={12} />
            </ActionButton>
          )}
        {variant !== 'dataset' &&
          knowledge_item.knowledgeItemType === 'document' && (
            <ActionButton
              title={t('knowledgeItems.action.chunks')}
              hoverVar="--color-accent"
              onClick={() => onChunks(knowledge_item)}
              data-testid={`chunks-${knowledge_item.id}`}
            >
              <Braces size={12} />
            </ActionButton>
          )}
        <div ref={(el) => menu.registerTrigger(knowledge_item.id, el)}>
          <ActionButton
            title={t('knowledgeItems.more')}
            hoverVar="--color-accent-soft"
            onClick={() => {
              resetMenuMode();
              menu.toggle(knowledge_item.id);
            }}
            data-testid={`more-${knowledge_item.id}`}
          >
            <MoreHorizontal size={variant === 'dataset' ? 16 : 12} />
          </ActionButton>
          <KnowledgeItemActionsMenu
            open={openId === knowledge_item.id}
            knowledgeItem={knowledge_item}
            variant={variant}
            menu={menu}
            menuRef={menuRef}
            menuMode={menuMode}
            menuItemClass={menuItemClass}
            kbs={kbs}
            onRename={onRename}
            onDownload={onDownload}
            onTags={onTags}
            onDelete={onDelete}
            onChunks={onChunks}
            onIndex={onIndex}
            onRetry={onRetry}
            showIndex={datasetCaps.showIndex}
            showRetry={datasetCaps.showRetry}
            showChunks={datasetCaps.showChunks}
            onAssign={onAssign}
            onBack={resetMenuMode}
            onAssignMode={setAssignModeId}
          />
        </div>
      </div>
    );
  };

  if (variant === 'dataset') {
    return (
      <KnowledgeItemsDatasetTable
        knowledgeItems={knowledgeItems}
        indexing={indexing}
        progressMap={progressMap}
        onSort={onSort}
        onPreview={onPreview}
        emptyMessage={emptyMessage}
        renderActionsCell={renderActionsCell}
      />
    );
  }

  const renderChunksCell = (knowledge_item: KnowledgeItem): React.ReactNode => {
    const progress = progressMap[knowledge_item.id];
    if (progress && progress.percentage < 100) {
      return (
        <CellCenter>
          <span className="text-xs font-mono text-[var(--color-text-secondary)]">
            {Math.round(progress.percentage)}%
          </span>
        </CellCenter>
      );
    }
    return (
      <CellCenter>
        <span className="text-xs font-mono text-[var(--color-text-secondary)]">
          {knowledge_item.chunkCount ?? '—'}
        </span>
      </CellCenter>
    );
  };

  const renderCell = (knowledge_item: KnowledgeItem, column: DataTableColumn) => {
    switch (column.key) {
      case 'name':
        return (
          <div className="flex items-center gap-2 min-w-0">
            <KnowledgeFileIcon name={knowledge_item.name} size={18} />
            <a
              href={`/knowledge-items/${knowledge_item.id}`}
              className="truncate text-sm font-medium text-[var(--color-text-primary)] cursor-pointer hover:underline hover:text-[var(--color-accent)]"
              title={t('knowledgeItems.detail.openDetail')}
              onClick={(e) => e.stopPropagation()}
            >
              {knowledge_item.name}
            </a>
            {knowledge_item.knowledgeItemType === 'qa' && (
              <span className="shrink-0 rounded bg-[var(--color-accent-soft)] px-1.5 py-0.5 text-2xs font-semibold text-[var(--color-accent)]">
                QA
              </span>
            )}
          </div>
        );
      case 'kb':
        return (
          <KbCell
            kbId={knowledge_item.knowledgeBaseId}
            kbNameById={kbNameById}
          />
        );
      case 'format':
        return (
          <CellCenter>
            <ExtBadge ext={getExt(knowledge_item.name)} />
          </CellCenter>
        );
      case 'size':
        return (
          <CellCenter>
            <span className="text-xs font-mono text-[var(--color-text-secondary)]">
              {formatSize(knowledge_item.sizeBytes)}
            </span>
          </CellCenter>
        );
      case 'status':
        return (
          <CellCenter>
            <StatusPill
              status={getKnowledgeItemStatus(
                knowledge_item,
                indexing,
                progressMap[knowledge_item.id],
              )}
              title={knowledge_item.indexError ?? undefined}
            />
          </CellCenter>
        );
      case 'chunks':
        return renderChunksCell(knowledge_item);
      case 'updated':
        return (
          <CellCenter>
            <span className="text-xs font-mono text-[var(--color-text-secondary)]">
              {formatUpdatedAt(knowledge_item.updatedAt)}
            </span>
          </CellCenter>
        );
      case 'actions':
        return renderActionsCell(knowledge_item);
      default:
        return null;
    }
  };

  return (
    <>
      <DataTable<KnowledgeItem>
        rows={knowledgeItems}
        columns={columns}
        rowKey={(a) => a.id}
        renderCell={(row, col) => renderCell(row, col)}
        onRowClick={(a) => onPreview(a)}
        rowTestId={(a) => `knowledge_item-item-${a.id}`}
        sortField={sortField}
        sortDir={sortDir}
        onSort={onSort}
        minWidth={isMobile ? 'max-content' : '100%'}
      />
    </>
  );
}
