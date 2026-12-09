import { createPortal } from 'react-dom';
import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  BookOpen,
  Braces,
  Download,
  Pencil,
  RotateCcw,
  Search,
  Tags,
  Trash2,
} from '@/components/icons/modules';
import type { KnowledgeItem } from '../../types/knowledgeItems';
import type { KnowledgeBase } from '@/data/knowledge_bases';
import UiButton from '@/ui/button';

interface KnowledgeItemActionsMenuProps {
  open: boolean;
  knowledgeItem: KnowledgeItem;
  variant: 'default' | 'fastgpt';
  menu: {
    pos: { top: number; right: number } | null;
    close: () => void;
  };
  menuRef: RefObject<HTMLDivElement | null>;
  menuMode: 'actions' | 'assign';
  menuItemClass: string;
  kbs: KnowledgeBase[];
  onRename: (item: KnowledgeItem) => void;
  onDownload?: (item: KnowledgeItem) => void;
  onTags?: (item: KnowledgeItem) => void;
  onDelete: (item: KnowledgeItem) => void;
  onChunks?: (item: KnowledgeItem) => void;
  onIndex?: (id: string) => void;
  onRetry?: (id: string) => void;
  showIndex?: boolean;
  showRetry?: boolean;
  showChunks?: boolean;
  onAssign?: (knowledgeItemId: string, kbId: string) => void;
  onBack: () => void;
  onAssignMode: (id: string) => void;
}

export default function KnowledgeItemActionsMenu({
  open,
  knowledgeItem,
  variant,
  menu,
  menuRef,
  menuMode,
  menuItemClass,
  kbs,
  onRename,
  onDownload,
  onTags,
  onDelete,
  onChunks,
  onIndex,
  onRetry,
  showIndex = false,
  showRetry = false,
  showChunks = false,
  onAssign,
  onBack,
  onAssignMode,
}: KnowledgeItemActionsMenuProps) {
  const { t } = useTranslation();

  if (!open || !menu.pos) return null;

  return createPortal(
    <div
      ref={menuRef as RefObject<HTMLDivElement>}
      style={{
        position: 'fixed',
        top: menu.pos.top,
        right: menu.pos.right,
      }}
      className="z-50 w-[140px] max-h-[320px] overflow-y-auto rounded-[10px] border border-[var(--color-border)] bg-[var(--color-surface-raised)] p-[5px] shadow-xl"
      role="menu"
      aria-label={t('knowledgeItems.more', { defaultValue: '更多操作' })}
      onClick={(e) => e.stopPropagation()}
    >
      {menuMode === 'actions' ? (
        <>
          {variant === 'fastgpt' ? (
            <>
              {showIndex && (
                <UiButton
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    menu.close();
                    onIndex?.(knowledgeItem.id);
                  }}
                  className={menuItemClass}
                  data-testid={`index-menu-${knowledgeItem.id}`}
                >
                  <Search size={14} strokeWidth={1.8} aria-hidden="true" />
                  {t('knowledgeItems.action.index', {
                    defaultValue: '建立索引',
                  })}
                </UiButton>
              )}
              {showRetry && (
                <UiButton
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    menu.close();
                    onRetry?.(knowledgeItem.id);
                  }}
                  className={menuItemClass}
                  data-testid={`retry-menu-${knowledgeItem.id}`}
                >
                  <RotateCcw size={14} strokeWidth={1.8} aria-hidden="true" />
                  {t('knowledgeItems.action.retry', { defaultValue: '重试' })}
                </UiButton>
              )}
              {showChunks && (
                <UiButton
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    menu.close();
                    onChunks?.(knowledgeItem);
                  }}
                  className={menuItemClass}
                  data-testid={`chunks-menu-${knowledgeItem.id}`}
                >
                  <Braces size={14} strokeWidth={1.8} aria-hidden="true" />
                  {t('knowledgeItems.action.chunks', {
                    defaultValue: '分块预览',
                  })}
                </UiButton>
              )}
              {(showIndex || showRetry || showChunks) && (
                <div
                  role="separator"
                  className="my-1 h-px bg-[var(--color-border-subtle)]"
                />
              )}
              <UiButton
                type="button"
                role="menuitem"
                onClick={() => {
                  menu.close();
                  onRename(knowledgeItem);
                }}
                className={menuItemClass}
                data-testid={`rename-${knowledgeItem.id}`}
              >
                <Pencil size={14} strokeWidth={1.8} aria-hidden="true" />
                {t('knowledgeItems.action.rename', { defaultValue: '重命名' })}
              </UiButton>
              <UiButton
                type="button"
                role="menuitem"
                onClick={() => {
                  menu.close();
                  onDownload?.(knowledgeItem);
                }}
                className={menuItemClass}
                data-testid={`download-${knowledgeItem.id}`}
              >
                <Download size={14} strokeWidth={1.8} aria-hidden="true" />
                {t('knowledgeItems.download', { defaultValue: '下载' })}
              </UiButton>
              <div
                role="separator"
                className="my-1 h-px bg-[var(--color-border-subtle)]"
              />
              <UiButton
                type="button"
                role="menuitem"
                onClick={() => {
                  menu.close();
                  onDelete(knowledgeItem);
                }}
                className={`${menuItemClass} text-[var(--color-danger)] hover:text-[var(--color-danger)]`}
                data-testid={`delete-${knowledgeItem.id}`}
              >
                <Trash2 size={14} strokeWidth={1.8} aria-hidden="true" />
                {t('knowledgeItems.action.delete', { defaultValue: '删除' })}
              </UiButton>
            </>
          ) : (
            <>
              <UiButton
                type="button"
                onClick={() => {
                  menu.close();
                  onRename(knowledgeItem);
                }}
                className={menuItemClass}
                data-testid={`rename-${knowledgeItem.id}`}
              >
                <Pencil size={12} /> {t('knowledgeItems.action.rename')}
              </UiButton>
              <UiButton
                type="button"
                onClick={() => {
                  menu.close();
                  onDownload?.(knowledgeItem);
                }}
                className={menuItemClass}
                data-testid={`download-${knowledgeItem.id}`}
              >
                <Download size={12} /> {t('knowledgeItems.download')}
              </UiButton>
              <UiButton
                type="button"
                onClick={() => {
                  menu.close();
                  onTags?.(knowledgeItem);
                }}
                className={menuItemClass}
                data-testid={`tags-${knowledgeItem.id}`}
              >
                <Tags size={12} /> {t('knowledgeItems.action.tags')}
              </UiButton>
              {onAssign && (
                <UiButton
                  type="button"
                  disabled={kbs.length === 0}
                  onClick={() => onAssignMode(knowledgeItem.id)}
                  className={`${menuItemClass} disabled:cursor-not-allowed disabled:opacity-50`}
                  data-testid={`assign-menu-${knowledgeItem.id}`}
                >
                  <BookOpen size={12} />{' '}
                  {t('knowledgeItems.uncategorized.assignAction')}
                </UiButton>
              )}
              <UiButton
                type="button"
                onClick={() => {
                  menu.close();
                  onDelete(knowledgeItem);
                }}
                className={`${menuItemClass} text-[var(--color-danger)] hover:text-[var(--color-danger)]`}
                data-testid={`delete-${knowledgeItem.id}`}
              >
                <Trash2 size={12} /> {t('knowledgeItems.action.delete')}
              </UiButton>
            </>
          )}
        </>
      ) : (
        <>
          <UiButton
            type="button"
            onClick={onBack}
            className="w-full text-left px-3 py-1.5 text-xs text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] flex items-center gap-2 border-b border-[var(--color-border-subtle)] mb-1"
          >
            <ArrowLeft size={12} /> {t('knowledgeItems.uncategorized.back')}
          </UiButton>
          {kbs.map((kb) => (
            <UiButton
              key={kb.id}
              type="button"
              onClick={() => {
                menu.close();
                onBack();
                onAssign?.(knowledgeItem.id, kb.id);
              }}
              data-testid={`assign-kb-${kb.id}`}
              className={`w-full text-left px-3 py-1.5 text-sm hover:bg-[var(--color-surface-hover)] flex items-center gap-2 ${
                knowledgeItem.knowledgeBaseId === kb.id
                  ? 'text-[var(--color-accent)]'
                  : ''
              }`}
            >
              <BookOpen size={12} /> {kb.name}
            </UiButton>
          ))}
        </>
      )}
    </div>,
    document.body,
  );
}
