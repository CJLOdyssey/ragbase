import { useRef, type DragEvent, type ReactNode } from 'react';
import LoadingState from '../shared/LoadingState';
import {
  FileText,
  FolderPlus,
  Image as ImageIcon,
  Link2,
  List,
  Search,
} from '@/components/icons/modules';
import type { KnowledgeBase } from '@/data/knowledge_bases';
import type { IndexProgress } from '@/data/knowledge_items';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';
import { useTranslation } from 'react-i18next';
import type { KnowledgeItem } from '../../types/knowledgeItems';
import KnowledgeItemsTable from './KnowledgeItemsTable';
import type { IndexingEntry } from './knowledgeItemUtils';
import {
  ALL_ACCEPT,
  DOCUMENT_ACCEPT,
  IMAGE_ACCEPT,
} from './knowledge_item_formats';

interface KnowledgeItemsDatasetViewProps {
  knowledgeItems: KnowledgeItem[];
  scopeKbName?: string;
  scopeKbId?: string;
  search: string;
  onSearch: (value: string) => void;
  newMenuOpen: boolean;
  onNewMenu: (value: boolean) => void;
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
  onUrlImport: () => void;
  kbs: KnowledgeBase[];
  onAssign: (knowledgeItemId: string, kbId: string) => void;
  validateAndUpload: (file: File) => void;
  /** 已归属知识库时打开四步导入向导；未提供则回退到文件选择器直传。 */
  onTextDataset?: () => void;
  dialogs: ReactNode;
}

export default function KnowledgeItemsDatasetView({
  knowledgeItems,
  scopeKbName,
  scopeKbId,
  search,
  onSearch,
  newMenuOpen,
  onNewMenu,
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
  onUrlImport,
  kbs,
  onAssign,
  validateAndUpload,
  onTextDataset,
  dialogs,
}: KnowledgeItemsDatasetViewProps) {
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const pickFile = (accept: string) => {
    const input = fileInputRef.current;
    if (!input) return;
    input.accept = accept;
    input.click();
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
            onClick={() => onNewMenu(!newMenuOpen)}
            disabled={uploadPending}
            aria-expanded={newMenuOpen}
            className="kb-ds-btn kb-ds-btn--primary"
          >
            <FolderPlus size={18} aria-hidden="true" />
            {t('knowledgeItems.dataset.newImport', {
              defaultValue: '新建/导入',
            })}
          </UiButton>
          {newMenuOpen && (
            <>
              <UiButton
                type="button"
                className="fixed inset-0 z-20 cursor-default bg-transparent"
                aria-label={t('common.close', { defaultValue: '关闭' })}
                onClick={() => onNewMenu(false)}
              />
              <div className="kb-ds-new__menu">
                <UiButton
                  type="button"
                  onClick={() => {
                    onNewMenu(false);
                    // 已归属知识库 → 四步导入向导（参数设置是库级配置）；
                    // 独立条目页没有库可写参数，回退到文件直传。
                    if (onTextDataset) onTextDataset();
                    else pickFile(DOCUMENT_ACCEPT);
                  }}
                >
                  <FileText size={13} aria-hidden="true" />
                  {t('knowledgeItems.dataset.newText', {
                    defaultValue: '文本数据集',
                  })}
                </UiButton>
                <UiButton
                  type="button"
                  onClick={() => {
                    onNewMenu(false);
                    pickFile(IMAGE_ACCEPT);
                  }}
                >
                  <ImageIcon size={13} aria-hidden="true" />
                  {t('knowledgeItems.dataset.newImage', {
                    defaultValue: '图片数据集',
                  })}
                </UiButton>
                <UiButton
                  type="button"
                  onClick={() => {
                    onNewMenu(false);
                    onUrlImport();
                  }}
                >
                  <Link2 size={13} aria-hidden="true" />
                  {t('knowledgeItems.dataset.importUrl', {
                    defaultValue: '从 URL 导入',
                  })}
                </UiButton>
              </div>
            </>
          )}
        </div>

        <UiInput
          ref={fileInputRef}
          type="file"
          accept={ALL_ACCEPT}
          className="hidden"
          data-testid="knowledge_item-file-input"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) validateAndUpload(file);
            event.currentTarget.value = '';
            event.currentTarget.accept = ALL_ACCEPT;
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
