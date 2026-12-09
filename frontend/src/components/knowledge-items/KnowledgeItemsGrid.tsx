import { useRef } from 'react';
import { createPortal } from 'react-dom';
import { DataGrid } from '../shared/list';
import { useRowMenu } from '../shared/list/useRowMenu';
import { STATUS_COLORS } from '../shared/statusColors';
import {
  Braces,
  Download,
  FileText,
  Image as ImageIcon,
  MoreHorizontal,
  Pencil,
  RotateCcw,
  Search,
  Tags,
  Trash2,
} from '@/components/icons/modules';
import { useTranslation } from 'react-i18next';
import type { KnowledgeItem } from '../../types/knowledgeItems';
import type { IndexProgress } from '@/data/knowledge_items';
import KnowledgeFileIcon from './KnowledgeFileIcon';
import { ActionButton, StatusPill } from './KnowledgeItemBadges';
import {
  getExt,
  getKnowledgeItemStatus,
  type IndexingEntry,
} from './knowledgeItemUtils';
import UiButton from '@/ui/button';

interface KnowledgeItemsGridProps {
  knowledgeItems: KnowledgeItem[];
  indexing: IndexingEntry[];
  progressMap: Record<string, IndexProgress>;
  onPreview: (knowledge_item: KnowledgeItem) => void;
  onChunks: (knowledge_item: KnowledgeItem) => void;
  onRename: (knowledge_item: KnowledgeItem) => void;
  onTags?: (knowledge_item: KnowledgeItem) => void;
  onDelete: (knowledge_item: KnowledgeItem) => void;
  onDownload?: (knowledge_item: KnowledgeItem) => void;
  onIndex: (id: string) => void;
  onRetry: (id: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export default function KnowledgeItemsGrid({
  knowledgeItems,
  indexing,
  progressMap,
  onPreview,
  onChunks,
  onRename,
  onTags,
  onDelete,
  onDownload,
  onIndex,
  onRetry,
}: KnowledgeItemsGridProps) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  // 列表页共用的行菜单状态机（DIP）。
  const menu = useRowMenu({ containerRef, menuRef });

  const renderCard = (knowledge_item: KnowledgeItem) => {
    const ext = getExt(knowledge_item.name);
    const progress = progressMap[knowledge_item.id];
    const status = getKnowledgeItemStatus(knowledge_item, indexing, progress);
    const isIndexingActive = indexing.some(
      (i) => i.id === knowledge_item.id && i.deadline > Date.now(),
    );
    return (
      <div
        onClick={() => onPreview(knowledge_item)}
        className="bg-[var(--color-surface-raised)] border border-[var(--color-border)] rounded-[14px] p-[18px] pb-3.5 cursor-pointer transition-all hover:border-[var(--color-border-strong)] hover:-translate-y-0.5 hover:shadow-[0_8px_32px_rgba(0,0,0,0.25)]"
        data-testid={`knowledge_item-item-${knowledge_item.id}`}
      >
        <div className="flex items-center gap-2.5 mb-2.5">
          <KnowledgeFileIcon name={knowledge_item.name} size={14} framed />
          <span
            className="text-[14px] font-semibold text-[var(--color-text-primary)] truncate flex-1 min-w-0"
            title={knowledge_item.name}
          >
            {knowledge_item.name}
          </span>
        </div>

        <div className="flex items-center gap-3 mb-3 text-[12px] text-[var(--color-text-secondary)]">
          <span className="font-mono uppercase">
            {ext || knowledge_item.knowledgeItemType}
          </span>
          <span className="text-[var(--color-text-tertiary)]">·</span>
          <span className="font-mono">
            {formatBytes(knowledge_item.sizeBytes)}
          </span>
        </div>

        {status === 'processing' && progress ? (
          <div className="flex items-center gap-2 mb-3">
            <div className="flex-1 h-1.5 rounded-full bg-[var(--color-border)] overflow-hidden">
              <div
                className="h-full rounded-full transition-[width] duration-300"
                style={{
                  width: `${Math.min(progress.percentage, 100)}%`,
                  background: STATUS_COLORS.amber,
                }}
              />
            </div>
            <span className="text-[11px] font-mono text-[var(--color-text-muted)] whitespace-nowrap">
              {progress.percentage}%
            </span>
          </div>
        ) : (
          <div className="mb-3">
            <StatusPill
              status={status}
              title={
                status === 'failed'
                  ? (knowledge_item.indexError ?? undefined)
                  : undefined
              }
            />
          </div>
        )}

        <div
          className="flex items-center gap-1.5 pt-3 border-t border-[var(--color-border)] relative"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="text-[var(--color-text-tertiary)]">
            {knowledge_item.knowledgeItemType === 'image' ? (
              <ImageIcon size={14} />
            ) : (
              <FileText size={14} />
            )}
          </div>
          <div className="ml-auto flex items-center gap-1.5">
            {knowledge_item.knowledgeItemType === 'document' &&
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
            {knowledge_item.knowledgeItemType === 'image' ? null : status ===
              'failed' ? (
              <ActionButton
                title={t('knowledgeItems.action.retry')}
                hoverVar="--color-accent-soft"
                onClick={() => onRetry(knowledge_item.id)}
                data-testid={`retry-${knowledge_item.id}`}
              >
                <RotateCcw size={12} />
              </ActionButton>
            ) : null}
            {knowledge_item.knowledgeItemType === 'document' && (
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
                onClick={() => menu.toggle(knowledge_item.id)}
                data-testid={`more-${knowledge_item.id}`}
              >
                <MoreHorizontal size={12} />
              </ActionButton>
              {menu.openId === knowledge_item.id &&
                menu.pos &&
                createPortal(
                  <div
                    ref={menuRef}
                    style={{
                      position: 'fixed',
                      top: menu.pos.top,
                      right: menu.pos.right,
                    }}
                    className="z-50 min-w-[140px] rounded-[10px] border border-[var(--color-border)] bg-[var(--color-surface-raised)] shadow-xl py-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <UiButton
                      type="button"
                      onClick={() => {
                        menu.close();
                        onRename(knowledge_item);
                      }}
                      className="w-full text-left px-3 py-1.5 text-sm hover:bg-[var(--color-surface-hover)] flex items-center gap-2"
                      data-testid={`rename-${knowledge_item.id}`}
                    >
                      <Pencil size={12} /> {t('knowledgeItems.action.rename')}
                    </UiButton>
                    <UiButton
                      type="button"
                      onClick={() => {
                        menu.close();
                        onDownload?.(knowledge_item);
                      }}
                      className="w-full text-left px-3 py-1.5 text-sm hover:bg-[var(--color-surface-hover)] flex items-center gap-2"
                      data-testid={`download-${knowledge_item.id}`}
                    >
                      <Download size={12} /> {t('knowledgeItems.download')}
                    </UiButton>
                    {onTags && (
                      <UiButton
                        type="button"
                        onClick={() => {
                          menu.close();
                          onTags(knowledge_item);
                        }}
                        className="w-full text-left px-3 py-1.5 text-sm hover:bg-[var(--color-surface-hover)] flex items-center gap-2"
                        data-testid={`tags-${knowledge_item.id}`}
                      >
                        <Tags size={12} /> {t('knowledgeItems.action.tags')}
                      </UiButton>
                    )}
                    <UiButton
                      type="button"
                      onClick={() => {
                        menu.close();
                        onDelete(knowledge_item);
                      }}
                      className="w-full text-left px-3 py-1.5 text-sm text-[var(--color-danger)] hover:bg-[var(--color-surface-hover)] flex items-center gap-2"
                      data-testid={`delete-${knowledge_item.id}`}
                    >
                      <Trash2 size={12} /> {t('knowledgeItems.action.delete')}
                    </UiButton>
                  </div>,
                  document.body,
                )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div ref={containerRef}>
      <DataGrid<KnowledgeItem>
        items={knowledgeItems}
        itemKey={(a) => a.id}
        renderItem={renderCard}
      />
    </div>
  );
}
