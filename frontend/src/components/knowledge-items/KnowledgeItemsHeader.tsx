import type { RefObject } from 'react';
import { FileText, FileUp, LayoutGrid, Link, Table2 } from '@/components/icons/modules';
import { useTranslation } from 'react-i18next';
import PageHeader from '../shared/PageHeader';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';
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

  return (
    <PageHeader
      title={hideTitle ? undefined : t('knowledgeItems.title')}
      description={hideTitle ? undefined : t('knowledgeItems.subtitle')}
      leading={
        hideTitle ? undefined : (
          <div className="w-7 h-7 rounded-lg flex items-center justify-center border text-[var(--color-accent-soft)] bg-[color-mix(in_srgb,var(--color-accent)_12%,transparent)] border-[color-mix(in_srgb,var(--color-accent)_22%,transparent)] shrink-0">
            <FileText size={14} />
          </div>
        )
      }
    >
      {/* URL导入 + 上传知识条目 + 视图切换 */}
      <div className="flex w-full items-center justify-between gap-2">
        <UiButton
          className="inline-flex items-center gap-2 min-h-[44px] px-3.5 rounded-full text-[13px] font-medium cursor-pointer border border-[var(--color-border)] bg-[var(--color-surface-raised)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-primary)] transition-colors"
          onClick={onUrlImport}
        >
          <Link size={15} />
          {t('knowledgeItems.urlImport.button')}
        </UiButton>

        <div className="flex items-center gap-2 shrink-0">
          <UiButton
            className="inline-flex items-center gap-2 min-h-[44px] px-3 sm:px-4 rounded-full border-none text-white text-[13px] font-medium cursor-pointer bg-[linear-gradient(135deg,var(--color-accent),var(--color-accent-hover))] shadow-[0_2px_10px_color-mix(in_srgb,var(--color-accent)_28%,transparent)] hover:shadow-[0_4px_18px_color-mix(in_srgb,var(--color-accent)_45%,transparent)] hover:-translate-y-px transition-all disabled:opacity-60 disabled:cursor-not-allowed"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploadPending}
          >
            <FileUp size={15} />
            {uploadPending
              ? t('knowledgeItems.upload.uploading')
              : t('knowledgeItems.upload.button')}
          </UiButton>

          <div className="flex items-center p-0.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-raised)]">
            {(['table', 'grid'] as const).map((v) => (
              <UiButton
                key={v}
                type="button"
                onClick={() => onViewChange(v)}
                aria-label={
                  v === 'table' ? t('knowledgeItems.viewTable') : t('knowledgeItems.viewGrid')
                }
                className={`min-w-[44px] min-h-[44px] rounded-md border-none cursor-pointer inline-flex items-center justify-center transition-colors ${view === v ? 'bg-[var(--color-surface-overlay)] text-[var(--color-text-primary)] shadow-sm' : 'bg-transparent text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)]'}`}
              >
                {v === 'table' ? <Table2 size={14} /> : <LayoutGrid size={14} />}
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
