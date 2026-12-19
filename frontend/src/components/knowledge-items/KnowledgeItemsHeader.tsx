import { useState, type RefObject } from 'react';
import PageHeader from '../shared/PageHeader';
import SidebarToggle from '../studio/SidebarToggle';
import { ChevronDown, FileUp, LayoutGrid, Link, Table2 } from '@/components/icons/modules';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';
import { useTranslation } from 'react-i18next';
import { ALL_ACCEPT } from './knowledge_item_formats';

export type ViewMode = 'table' | 'grid';

interface KnowledgeItemsHeaderProps {
  view: ViewMode;
  onViewChange: (v: ViewMode) => void;
  onUrlImport: () => void;
  fileInputRef: RefObject<HTMLInputElement | null>;
  uploadPending: boolean;
  onFileSelect?: (file: File) => void;
  /** 嵌入知识库详情页时隐藏页级标题，只保留动作行。 */
  hideTitle?: boolean;
}

export default function KnowledgeItemsHeader({
  view,
  onViewChange,
  onUrlImport,
  fileInputRef,
  uploadPending,
  onFileSelect,
  hideTitle = false,
}: KnowledgeItemsHeaderProps) {
  const { t } = useTranslation();
  const [importMenuOpen, setImportMenuOpen] = useState(false);

  return (
    <PageHeader
      title={hideTitle ? undefined : t('knowledgeItems.title')}
      description={hideTitle ? undefined : t('knowledgeItems.subtitle')}
      leading={hideTitle ? undefined : <SidebarToggle />}
    >
      {/* 单一导入入口（默认本地文件）+ 更多导入来源 + 视图切换 */}
      <div className="flex w-full items-center justify-end gap-2">
        <div className="flex items-center gap-2 shrink-0">
          <div className="relative flex items-center">
            <UiButton
              className="inline-flex items-center gap-2 min-h-[44px] px-3 sm:px-4 rounded-l-full rounded-r-none border-none text-white text-sm font-medium cursor-pointer bg-[linear-gradient(135deg,var(--color-accent),var(--color-accent-hover))] shadow-[var(--shadow-sm)] hover:shadow-[var(--shadow-md)] hover:-translate-y-px transition-all disabled:opacity-60 disabled:cursor-not-allowed"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploadPending}
              data-testid="knowledgeItems-global-import-btn"
            >
              <FileUp size={15} />
              {uploadPending
                ? t('knowledgeItems.upload.uploading')
                : t('knowledgeItems.dataset.import', { defaultValue: '导入' })}
            </UiButton>
            <UiButton
              className="inline-flex items-center justify-center min-h-[44px] min-w-[36px] rounded-r-full rounded-l-none border-none border-l border-white/25 text-white text-sm cursor-pointer bg-[linear-gradient(135deg,var(--color-accent),var(--color-accent-hover))] shadow-[var(--shadow-sm)] hover:shadow-[var(--shadow-md)] transition-all disabled:opacity-60 disabled:cursor-not-allowed"
              onClick={() => setImportMenuOpen((open) => !open)}
              disabled={uploadPending}
              aria-label={t('knowledgeItems.importPage.moreSources', {
                defaultValue: '更多导入方式',
              })}
              aria-expanded={importMenuOpen}
              data-testid="knowledgeItems-global-import-menu-btn"
            >
              <ChevronDown size={14} />
            </UiButton>
            {importMenuOpen && (
              <>
                <UiButton
                  type="button"
                  variant="ghost"
                  className="fixed inset-0 z-20 cursor-default"
                  aria-label={t('common.close', { defaultValue: '关闭' })}
                  onClick={() => setImportMenuOpen(false)}
                />
                <div
                  className="absolute right-0 top-full z-30 mt-1 min-w-[160px] rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-raised)] p-1 shadow-[var(--shadow-md)]"
                  role="menu"
                >
                  <UiButton
                    type="button"
                    role="menuitem"
                    variant="ghost"
                    size="sm"
                    fullWidth
                    className="justify-start"
                    onClick={() => {
                      setImportMenuOpen(false);
                      onUrlImport();
                    }}
                    data-testid="knowledgeItems-global-import-url"
                  >
                    <Link size={14} aria-hidden="true" />
                    {t('knowledgeItems.urlImport.button', {
                      defaultValue: 'URL 导入',
                    })}
                  </UiButton>
                </div>
              </>
            )}
          </div>

          <div className="flex items-center p-0.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-raised)]">
            {(['table', 'grid'] as const).map((v) => (
              <UiButton
                key={v}
                type="button"
                onClick={() => onViewChange(v)}
                aria-label={
                  v === 'table'
                    ? t('knowledgeItems.viewTable')
                    : t('knowledgeItems.viewGrid')
                }
                className={`min-w-[44px] min-h-[44px] rounded-md border-none cursor-pointer inline-flex items-center justify-center transition-colors ${view === v ? 'bg-[var(--color-surface-overlay)] text-[var(--color-text-primary)] shadow-sm' : 'bg-transparent text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)]'}`}
              >
                {v === 'table' ? (
                  <Table2 size={14} />
                ) : (
                  <LayoutGrid size={14} />
                )}
              </UiButton>
            ))}
          </div>
        </div>
      </div>

      <UiInput
        ref={fileInputRef as RefObject<HTMLInputElement>}
        type="file"
        accept={ALL_ACCEPT}
        className="hidden"
        data-testid="knowledge_item-file-input"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && onFileSelect) onFileSelect(f);
          e.currentTarget.value = '';
        }}
      />
    </PageHeader>
  );
}
