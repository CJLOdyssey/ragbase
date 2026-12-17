import { useRef, useState, type DragEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { FileText, Trash2, Upload } from '@/components/icons/modules';
import UiButton from '@/ui/button';
import { StatusPill } from '../../shared/list/badges';
import { statusColor } from '../../shared/statusColors';
import {
  DOCUMENT_ACCEPT_WITH_EXTENSIONS,
  WIZARD_MAX_DOC_BYTES,
  WIZARD_MAX_FILES,
} from '../knowledge_item_formats';
import type { ImportWizardController } from './useImportWizard';

/** 第 1 步：选择文件 —— 拖拽/点选，选完立刻上传（此时不索引）。 */
export default function StepSelectFiles({
  wizard,
}: {
  wizard: ImportWizardController;
}) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const { entries, addFiles, removeFile, retryUpload, formatSize } = wizard;

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    // 拖入目录时浏览器只给一个 0 字节占位项：直接当空文件提示是误导，
    // 支持范围已写在入口说明里，这里静默忽略目录即可。
    const hasFolder = Array.from(event.dataTransfer.items ?? []).some((item) => {
      const entry = (
        item as DataTransferItem & {
          webkitGetAsEntry?: () => { isDirectory: boolean } | null;
        }
      ).webkitGetAsEntry?.();
      return entry?.isDirectory === true;
    });
    const files = Array.from(event.dataTransfer.files ?? []);
    addFiles(hasFolder ? files.filter((file) => file.size > 0) : files);
  };

  const maxMb = Math.round(WIZARD_MAX_DOC_BYTES / (1024 * 1024));

  return (
    <div className="flex flex-col gap-4">
      <div
        data-testid="wizard-dropzone"
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            inputRef.current?.click();
          }
        }}
        className={`flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed px-6 py-12 text-center transition-colors cursor-pointer ${
          dragging
            ? 'border-[var(--color-accent)] bg-[var(--color-surface-hover)]'
            : 'border-[var(--color-border)] hover:border-[var(--color-border-strong)]'
        }`}
      >
        <Upload size={28} aria-hidden="true" />
        <p className="text-sm font-medium text-[var(--color-text-primary)] m-0">
          {t('knowledgeItems.wizard.select.dropTitle', {
            defaultValue: '点击或拖拽文件到此处上传',
          })}
        </p>
        <p className="text-xs text-[var(--color-text-muted)] m-0">
          {t('knowledgeItems.wizard.select.dropHint', {
            max: WIZARD_MAX_FILES,
            size: maxMb,
            defaultValue:
              '支持 PDF、Word、PPT、Excel、TXT、Markdown、HTML、ipynb 等格式；单次最多 {{max}} 个文件，单个文件不超过 {{size}} MB',
          })}
        </p>
      </div>

      <input
        ref={inputRef}
        type="file"
        multiple
        accept={DOCUMENT_ACCEPT_WITH_EXTENSIONS}
        className="hidden"
        data-testid="wizard-file-input"
        onChange={(event) => {
          addFiles(Array.from(event.target.files ?? []));
          event.currentTarget.value = '';
        }}
      />

      {entries.length > 0 && (
        <ul
          className="flex flex-col gap-2 m-0 p-0 list-none"
          data-testid="wizard-file-list"
        >
          {entries.map((entry) => (
            <li
              key={entry.uid}
              className="flex items-center gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-raised)] px-3 py-2.5"
            >
              <FileText size={16} aria-hidden="true" />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm text-[var(--color-text-primary)]">
                  {entry.name}
                </span>
                <span className="text-xs text-[var(--color-text-muted)]">
                  {formatSize(entry.size)}
                </span>
              </div>

              {entry.uploadStatus === 'uploading' && (
                <div className="flex w-28 items-center gap-2">
                  <div className="h-1 flex-1 overflow-hidden rounded-full bg-[var(--color-surface-hover)]">
                    <div
                      className="h-full rounded-full bg-[var(--color-accent)] transition-[width]"
                      style={{ width: `${entry.uploadProgress}%` }}
                    />
                  </div>
                  <span className="text-xs tabular-nums text-[var(--color-text-secondary)]">
                    {entry.uploadProgress}%
                  </span>
                </div>
              )}

              {entry.uploadStatus === 'uploaded' && (
                <StatusPill
                  label={t('knowledgeItems.wizard.select.uploaded', {
                    defaultValue: '已上传',
                  })}
                  color={statusColor('indexed')}
                />
              )}

              {entry.uploadStatus === 'failed' && (
                <>
                  <StatusPill
                    label={t('knowledgeItems.wizard.select.uploadFailed', {
                      defaultValue: '上传失败',
                    })}
                    color={statusColor('failed')}
                  />
                  <UiButton
                    type="button"
                    variant="link"
                    size="sm"
                    onClick={() => retryUpload(entry.uid)}
                  >
                    {t('knowledgeItems.list.retry', { defaultValue: '重试' })}
                  </UiButton>
                </>
              )}

              <UiButton
                type="button"
                variant="ghost"
                iconOnly
                size="sm"
                aria-label={t('confirm.delete', { defaultValue: '删除' })}
                title={t('confirm.delete', { defaultValue: '删除' })}
                onClick={() => void removeFile(entry.uid)}
              >
                <Trash2 size={14} />
              </UiButton>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
