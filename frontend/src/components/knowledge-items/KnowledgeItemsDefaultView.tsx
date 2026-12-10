import type { DragEvent, ReactNode, RefObject } from 'react';
import EmptyState from '../shared/EmptyState';
import LoadingState from '../shared/LoadingState';
import PageShell from '../shared/PageShell';
import { FileText, Plus } from '@/components/icons/modules';
import type { KnowledgeBase } from '@/data/knowledge_bases';
import type { IndexProgress } from '@/data/knowledge_items';
import UiButton from '@/ui/button';
import { useTranslation } from 'react-i18next';
import type { KnowledgeItem } from '../../types/knowledgeItems';
import KbFilterChip from './KbFilterChip';
import KnowledgeItemsGrid from './KnowledgeItemsGrid';
import KnowledgeItemsHeader, { type ViewMode } from './KnowledgeItemsHeader';
import KnowledgeItemsStats from './KnowledgeItemsStats';
import KnowledgeItemsTable from './KnowledgeItemsTable';
import KnowledgeItemsToolbar from './KnowledgeItemsToolbar';
import KnowledgeItemsUncategorizedBanner from './KnowledgeItemsUncategorizedBanner';
import type { IndexingEntry, TimeRange } from './knowledgeItemUtils';

interface Stats {
  total: number;
  indexed: number;
  processing: number;
  failed: number;
  totalBytes: number;
}

interface KnowledgeItemsDefaultViewProps {
  embedded: boolean;
  scopeKbId?: string;
  scopeKbName?: string;
  view: ViewMode;
  onViewChange: (view: ViewMode) => void;
  onUrlImport: () => void;
  fileInputRef: RefObject<HTMLInputElement | null>;
  uploadPending: boolean;
  onFileSelect: (file: File) => void;
  scrollRef: RefObject<HTMLDivElement | null>;
  dragging: boolean;
  onDragging: (value: boolean) => void;
  onDrop: (event: DragEvent) => void;
  isLoading: boolean;
  showEmpty: boolean;
  showFilteredEmpty: boolean;
  uncategorizedCount: number;
  kbFilter: string;
  kbs: KnowledgeBase[];
  onKbFilter: (value: string) => void;
  stats: Stats;
  filteredCount: number;
  search: string;
  onSearch: (value: string) => void;
  formats: string[];
  onFormatsChange: (value: string[]) => void;
  statuses: string[];
  onStatusesChange: (value: string[]) => void;
  timeRange: TimeRange;
  onTimeRangeChange: (value: TimeRange) => void;
  customFrom: string;
  customTo: string;
  onCustomTimeChange: (from: string, to: string) => void;
  visibleItems: KnowledgeItem[];
  sortedKnowledgeItems: KnowledgeItem[];
  indexing: IndexingEntry[];
  progressMap: Record<string, IndexProgress>;
  sortField?: string | null;
  sortDir?: 'asc' | 'desc';
  onSort: (field: string) => void;
  onPreview: (item: KnowledgeItem) => void;
  onChunks: (item: KnowledgeItem) => void;
  onRename: (item: KnowledgeItem) => void;
  onTags: (item: KnowledgeItem) => void;
  onDelete: (item: KnowledgeItem) => void;
  onDownload: (item: KnowledgeItem) => void;
  onIndex: (id: string) => void;
  onRetry: (id: string) => void;
  onAssign: (knowledgeItemId: string, kbId: string) => void;
  dialogs: ReactNode;
}

export default function KnowledgeItemsDefaultView({
  embedded,
  scopeKbId,
  scopeKbName,
  view,
  onViewChange,
  onUrlImport,
  fileInputRef,
  uploadPending,
  onFileSelect,
  scrollRef,
  dragging,
  onDragging,
  onDrop,
  isLoading,
  showEmpty,
  showFilteredEmpty,
  uncategorizedCount,
  kbFilter,
  kbs,
  onKbFilter,
  stats,
  filteredCount,
  search,
  onSearch,
  formats,
  onFormatsChange,
  statuses,
  onStatusesChange,
  timeRange,
  onTimeRangeChange,
  customFrom,
  customTo,
  onCustomTimeChange,
  visibleItems,
  sortedKnowledgeItems,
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
  onAssign,
  dialogs,
}: KnowledgeItemsDefaultViewProps) {
  const { t } = useTranslation();

  return (
    <div
      className="h-full"
      data-scope-kb={scopeKbName || scopeKbId || undefined}
    >
      <PageShell>
        <KnowledgeItemsHeader
          view={view}
          onViewChange={onViewChange}
          onUrlImport={onUrlImport}
          fileInputRef={fileInputRef}
          uploadPending={uploadPending}
          onFileSelect={onFileSelect}
          hideTitle={embedded}
        />

        <div
          ref={scrollRef as RefObject<HTMLDivElement>}
          className="page-content page-scroll flex-1 overflow-y-auto min-h-0 relative px-4 sm:px-6 lg:px-10 py-6"
          onDragOver={(e) => {
            e.preventDefault();
            onDragging(true);
          }}
          onDragLeave={() => onDragging(false)}
          onDrop={onDrop}
        >
          {dragging && (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-[var(--accent-8)] border-2 border-dashed border-[var(--color-accent)] rounded-xl pointer-events-none m-6">
              <span className="text-sm font-bold text-[var(--color-accent)]">
                松手上传知识条目
              </span>
            </div>
          )}
          {isLoading ? (
            <LoadingState centered />
          ) : showEmpty ? (
            <div className="kb-fast-dataset__empty rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-card)] min-h-[50vh] px-6 flex flex-col items-center justify-center text-center">
              <EmptyState
                icon={<FileText size={24} />}
                title={t('knowledgeItems.list.empty')}
                description={t('knowledgeItems.list.emptyDesc')}
                action={
                  <UiButton
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-full border-none bg-[var(--color-accent)] px-4 text-sm font-medium text-[var(--color-text-on-accent)] transition-colors hover:bg-[var(--color-accent-hover)]"
                  >
                    <Plus size={14} />
                    {t('knowledgeItems.upload.button')}
                  </UiButton>
                }
              />
            </div>
          ) : (
            <div className="flex flex-col gap-5">
              {!scopeKbId && (
                <KnowledgeItemsUncategorizedBanner
                  count={uncategorizedCount}
                  onHandle={() => {
                    onViewChange('table');
                    onKbFilter('unassigned');
                  }}
                />
              )}

              {!scopeKbId && kbFilter !== 'all' && (
                <KbFilterChip
                  kbFilter={kbFilter}
                  kbName={kbs.find((k) => k.id === kbFilter)?.name}
                  onClear={() => onKbFilter('all')}
                />
              )}

              <KnowledgeItemsStats
                total={stats.total}
                indexed={stats.indexed}
                processing={stats.processing}
                failed={stats.failed}
                totalBytes={stats.totalBytes}
                filteredCount={filteredCount}
              />

              <KnowledgeItemsToolbar
                search={search}
                onSearch={onSearch}
                formats={formats}
                onFormatsChange={onFormatsChange}
                statuses={statuses}
                onStatusesChange={onStatusesChange}
                kbFilter={kbFilter}
                onKbFilterChange={onKbFilter}
                kbs={kbs}
                timeRange={timeRange}
                onTimeRangeChange={onTimeRangeChange}
                customFrom={customFrom}
                customTo={customTo}
                onCustomTimeChange={onCustomTimeChange}
                hideKbFilter={Boolean(scopeKbId)}
              />

              {showFilteredEmpty ? (
                <div className="kb-fast-dataset__empty rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-card)] min-h-[50vh] px-6 flex flex-col items-center justify-center text-center">
                  <EmptyState
                    icon={<FileText size={24} />}
                    title={t('knowledgeItems.noMatch')}
                    description={t('knowledgeItems.noMatchDesc')}
                    action={
                      <UiButton
                        type="button"
                        onClick={() => {
                          onSearch('');
                          onFormatsChange([]);
                          onStatusesChange([]);
                          onKbFilter('all');
                          onTimeRangeChange('all');
                          onCustomTimeChange('', '');
                        }}
                        className="inline-flex min-h-9 items-center rounded-full border border-[var(--color-border)] bg-[var(--color-surface-raised)] px-4 text-sm font-medium text-[var(--color-text-secondary)] transition-colors hover:text-[var(--color-text-primary)]"
                      >
                        {t('common.clearFilters', { defaultValue: '清除筛选' })}
                      </UiButton>
                    }
                  />
                </div>
              ) : view === 'table' ? (
                <KnowledgeItemsTable
                  knowledgeItems={visibleItems}
                  variant="default"
                  indexing={indexing}
                  progressMap={progressMap}
                  sortField={sortField}
                  sortDir={sortDir}
                  onSort={onSort}
                  onPreview={onPreview}
                  onChunks={onChunks}
                  onRename={onRename}
                  onTags={onTags}
                  onDelete={onDelete}
                  onDownload={onDownload}
                  onIndex={onIndex}
                  onRetry={onRetry}
                  kbs={kbs}
                  onAssign={onAssign}
                />
              ) : (
                <KnowledgeItemsGrid
                  knowledgeItems={sortedKnowledgeItems}
                  indexing={indexing}
                  progressMap={progressMap}
                  onPreview={onPreview}
                  onChunks={onChunks}
                  onRename={onRename}
                  onTags={onTags}
                  onDelete={onDelete}
                  onDownload={onDownload}
                  onIndex={onIndex}
                  onRetry={onRetry}
                />
              )}
            </div>
          )}
        </div>
      </PageShell>

      {dialogs}
    </div>
  );
}
