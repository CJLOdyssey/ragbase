import { useRef, type DragEvent, type ReactNode } from 'react';
import LoadingState from '../shared/LoadingState';
import { FolderPlus, List, Search } from '@/components/icons/modules';
import type { KnowledgeBase } from '@/data/knowledge_bases';
import type { IndexProgress } from '@/data/knowledge_items';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';
import { useTranslation } from 'react-i18next';
import type { KnowledgeItem } from '../../types/knowledgeItems';
import KnowledgeItemsTable from './KnowledgeItemsTable';
import type { IndexingEntry } from './knowledgeItemUtils';
import { ALL_ACCEPT_WITH_EXTENSIONS } from './knowledge_item_formats';

interface KnowledgeItemsDatasetViewProps {
  knowledgeItems: KnowledgeItem[];
  scopeKbName?: string;
  scopeKbId?: string;
  search: string;
  onSearch: (value: string) => void;
  uploadPending: boolean;
  dragging: boolean;
  onDragging: (value: boolean) => void;
  onDrop: (event: DragEvent) => void;
  isLoading: boolean;
  visibleItems: KnowledgeItem[];
  datasetEmptyMessage: string;
  indexing: IndexingEntry[];
  progressMap: Record<string, IndexProgress>;
  sortField?: string | null;
  sortDir?: 'asc' | 'desc';
  onSort: (field: string) => void;
  onPreview: (item: KnowledgeItem) => void;
  onChunks: (item: KnowledgeItem) => void;
  onRename: (item: KnowledgeItem) => void;
  onDelete: (item: KnowledgeItem) => void;
  onDownload: (item: KnowledgeItem) => void;
  onIndex: (id: string) => void;
  onRetry: (id: string) => void;
  kbs: KnowledgeBase[];
  onAssign: (knowledgeItemId: string, kbId: string) => void;
  validateAndUpload: (file: File) => void;
  /** 已归属知识库时打开本地导入向导；未提供则回退到本地文件选择器直传。 */
  onImport?: () => void;
  dialogs: ReactNode;
}

export default function KnowledgeItemsDatasetView({
  knowledgeItems,
  scopeKbName,
  scopeKbId,
  search,
  onSearch,
  uploadPending,
  dragging,
  onDragging,
  onDrop,
  isLoading,
  visibleItems,
  datasetEmptyMessage,
  indexing,
  progressMap,
  sortField,
  sortDir,
  onSort,
  onPreview,
  onChunks,
  onRename,
  onDelete,
  onDownload,
  onIndex,
  onRetry,
  kbs,
  onAssign,
  validateAndUpload,
  onImport,
  dialogs,
}: KnowledgeItemsDatasetViewProps) {
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleImport = () => {
    // 单个知识库内默认直接进入本地文件导入向导；
    // 未归属知识库的兜底场景才退回单文件直传。
    if (onImport) {
      onImport();
      return;
    }
    fileInputRef.current?.click();
  };

  return (
    <div
      className="kb-ds-workspace"
      data-scope-kb={scopeKbName || scopeKbId || undefined}
    >
      <div className="kb-ds-toolbar">
        <div className="kb-ds-count">
          <List size={20} aria-hidden="true" />
          <span>
            {t('knowledgeItems.dataset.fileCount', {
              count: knowledgeItems.length,
              defaultValue: '文件 ({{count}})',
            })}
          </span>
        </div>

        <div className="kb-ds-search">
          <Search size={16} aria-hidden="true" />
          <UiInput
            value={search}
            onChange={(event) => onSearch(event.target.value)}
            placeholder={t('knowledgeItems.dataset.searchPlaceholder', {
              defaultValue: '搜索',
            })}
            aria-label={t('knowledgeItems.dataset.searchPlaceholder', {
              defaultValue: '搜索',
            })}
            data-testid="knowledgeItems-search"
          />
        </div>

        <div className="kb-ds-spacer" />

        <div className="kb-ds-new">
          <UiButton
            type="button"
            onClick={handleImport}
            disabled={uploadPending}
            className="kb-ds-btn kb-ds-btn--primary"
            data-testid="knowledgeItems-import-btn"
          >
            <FolderPlus size={18} aria-hidden="true" />
            {t('knowledgeItems.dataset.import', {
              defaultValue: '导入',
            })}
          </UiButton>
        </div>

        <UiInput
          ref={fileInputRef}
          type="file"
          accept={ALL_ACCEPT_WITH_EXTENSIONS}
          className="hidden"
          data-testid="knowledge_item-file-input"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) validateAndUpload(file);
            event.currentTarget.value = '';
          }}
        />
      </div>

      <div
        className="kb-ds-table-wrap relative"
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
              {t('knowledgeItems.dropHint', { defaultValue: '松手上传知识条目' })}
            </span>
          </div>
        )}

        {isLoading ? (
          <LoadingState centered />
        ) : (
          <KnowledgeItemsTable
            knowledgeItems={visibleItems}
            variant="dataset"
            emptyMessage={datasetEmptyMessage}
            indexing={indexing}
            progressMap={progressMap}
            sortField={sortField}
            sortDir={sortDir}
            onSort={onSort}
            onPreview={onPreview}
            onChunks={onChunks}
            onRename={onRename}
            onDelete={onDelete}
            onDownload={onDownload}
            onIndex={onIndex}
            onRetry={onRetry}
            kbs={kbs}
            onAssign={onAssign}
          />
        )}
      </div>

      {dialogs}
    </div>
  );
}
