import { useRef, type ReactNode, type DragEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArchiveRestore,
  FilePlus2,
  FileText,
  Folder,
  FolderPlus,
  Image as ImageIcon,
  LayoutTemplate,
  List,
  Search,
} from '@/components/icons/modules';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';
import type { KnowledgeBase } from '@/data/knowledge_bases';
import type { IndexProgress } from '@/data/knowledge_items';
import type { KnowledgeItem } from '../../types/knowledgeItems';
import KnowledgeItemsTable from './KnowledgeItemsTable';
import LoadingState from '../shared/LoadingState';
import type { IndexingEntry } from './knowledgeItemUtils';

interface KnowledgeItemsFastGptViewProps {
  knowledgeItems: KnowledgeItem[];
  scopeKbName?: string;
  scopeKbId?: string;
  search: string;
  onSearch: (value: string) => void;
  newMenuOpen: boolean;
  onNewMenu: (value: boolean) => void;
  uploadPending: boolean;
  notAvailable: (label: string) => void;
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
  dialogs: ReactNode;
}

export default function KnowledgeItemsFastGptView({
  knowledgeItems,
  scopeKbName,
  scopeKbId,
  search,
  onSearch,
  newMenuOpen,
  onNewMenu,
  uploadPending,
  notAvailable,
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
  dialogs,
}: KnowledgeItemsFastGptViewProps) {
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
                    notAvailable(
                      t('knowledgeItems.dataset.newFolder', {
                        defaultValue: '文件夹',
                      }),
                    );
                  }}
                >
                  <Folder
                    size={13}
                    className="text-[#FDB022]"
                    aria-hidden="true"
                  />
                  {t('knowledgeItems.dataset.newFolder', {
                    defaultValue: '文件夹',
                  })}
                </UiButton>
                <UiButton
                  type="button"
                  onClick={() => {
                    onNewMenu(false);
                    pickFile(
                      'text/plain,text/markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                    );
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
                    pickFile('image/png,image/jpeg,image/webp');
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
                    notAvailable(
                      t('knowledgeItems.dataset.newBlank', {
                        defaultValue: '空白数据集',
                      }),
                    );
                  }}
                >
                  <FilePlus2 size={13} aria-hidden="true" />
                  {t('knowledgeItems.dataset.newBlank', {
                    defaultValue: '空白数据集',
                  })}
                </UiButton>
                <div className="kb-ds-new__sep" role="separator" />
                <UiButton
                  type="button"
                  onClick={() => {
                    onNewMenu(false);
                    notAvailable(
                      t('knowledgeItems.dataset.importTemplate', {
                        defaultValue: '模板导入',
                      }),
                    );
                  }}
                >
                  <LayoutTemplate size={13} aria-hidden="true" />
                  {t('knowledgeItems.dataset.importTemplate', {
                    defaultValue: '模板导入',
                  })}
                </UiButton>
                <UiButton
                  type="button"
                  onClick={() => {
                    onNewMenu(false);
                    notAvailable(
                      t('knowledgeItems.dataset.importBackup', {
                        defaultValue: '备份导入',
                      }),
                    );
                  }}
                >
                  <ArchiveRestore size={13} aria-hidden="true" />
                  {t('knowledgeItems.dataset.importBackup', {
                    defaultValue: '备份导入',
                  })}
                </UiButton>
              </div>
            </>
          )}
        </div>

        <UiInput
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,application/pdf,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="hidden"
          data-testid="knowledge_item-file-input"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) validateAndUpload(file);
            event.currentTarget.value = '';
            event.currentTarget.accept =
              'image/png,image/jpeg,image/webp,application/pdf,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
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
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-[color-mix(in_srgb,var(--color-accent)_8%,transparent)] border-2 border-dashed border-[var(--color-accent)] rounded-[12px] pointer-events-none m-6">
            <span className="text-sm font-bold text-[var(--color-accent)]">
              松手上传知识条目
            </span>
          </div>
        )}

        {isLoading ? (
          <LoadingState centered />
        ) : (
          <KnowledgeItemsTable
            knowledgeItems={visibleItems}
            variant="fastgpt"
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
