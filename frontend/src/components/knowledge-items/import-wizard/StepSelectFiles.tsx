import { useRef, useState, type DragEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Trash2, Upload } from '@/components/icons/modules';
import UiButton from '@/ui/button';
import KnowledgeFileIcon from '../KnowledgeFileIcon';
import {
  ALL_ACCEPT_WITH_EXTENSIONS,
  WIZARD_MAX_DOC_BYTES,
  WIZARD_MAX_IMAGE_BYTES,
  WIZARD_MAX_FILES,
} from '../knowledge_item_formats';
import type { ImportWizardController } from './useImportWizard';

/** 仅展示扩展名（过滤掉 DOC_TYPES 里的 MIME 类型），与设计稿「支持 .txt .docx …」一致。 */
const SUPPORTED_EXTENSIONS_LINE = ALL_ACCEPT_WITH_EXTENSIONS.split(',')
  .filter((item) => item.trim().startsWith('.'))
  .join(' ');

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
    <div className="flex flex-col px-5 pb-4 pt-5">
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
        className={`flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed px-6 py-12 text-center transition-colors cursor-pointer ${
          dragging
            ? 'border-[var(--color-accent)] bg-[var(--color-accent-tint)]'
            : 'border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:border-[var(--color-accent)]'
        }`}
      >
        <span className="mb-1 flex h-11 w-11 items-center justify-center rounded-full bg-[var(--color-accent-tint)] text-[var(--color-accent)]">
          <Upload size={20} aria-hidden="true" />
        </span>
        <p className="m-0 text-sm text-[var(--color-text-primary)]">
          {t('knowledgeItems.wizard.select.dropTitle', {
            defaultValue: '点击或拖动文件到此处上传',
          })}
        </p>
        <p className="m-0 max-w-[720px] break-words text-xs leading-relaxed text-[var(--color-text-muted)]">
          {t('knowledgeItems.wizard.select.supportedTypes', {
            types: SUPPORTED_EXTENSIONS_LINE,
            defaultValue: '支持 {{types}} 类型文件',
          })}
        </p>
        <p className="m-0 text-xs text-[var(--color-text-muted)]">
          {t('knowledgeItems.wizard.select.limitLine', {
            max: WIZARD_MAX_FILES,
            size: maxMb,
            defaultValue: '单次可上传 {{max}} 个 {{size}} MB 的文件',
          })}
        </p>
        <p className="m-0 text-xs text-[var(--color-text-muted)]">
          {t('knowledgeItems.wizard.select.imageHint', {
            max: Math.round(WIZARD_MAX_IMAGE_BYTES / (1024 * 1024)),
            defaultValue: '图片（单张 ≤ {{max}} MB）仅作为文件存储，不参与索引',
          })}
        </p>
      </div>

      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ALL_ACCEPT_WITH_EXTENSIONS}
        className="hidden"
        data-testid="wizard-file-input"
        onChange={(event) => {
          addFiles(Array.from(event.target.files ?? []));
          event.currentTarget.value = '';
        }}
      />

      {entries.length > 0 && (
        <table className="mt-5 w-full border-collapse table-fixed">
          <colgroup>
            <col style={{ width: '50%' }} />
            <col style={{ width: '24%' }} />
            <col style={{ width: '16%' }} />
            <col style={{ width: '10%' }} />
          </colgroup>
          <thead>
            <tr className="text-left text-xs font-normal text-[var(--color-text-muted)]">
              <th className="border-b border-[var(--color-border)] px-2 pb-2.5 font-normal">
                {t('knowledgeItems.wizard.select.colName', { defaultValue: '文件名' })}
              </th>
              <th className="border-b border-[var(--color-border)] px-2 pb-2.5 font-normal">
                {t('knowledgeItems.wizard.select.colProgress', {
                  defaultValue: '文件上传进度',
                })}
              </th>
              <th className="border-b border-[var(--color-border)] px-2 pb-2.5 font-normal">
                {t('knowledgeItems.wizard.select.colSize', { defaultValue: '文件大小' })}
              </th>
              <th className="border-b border-[var(--color-border)] px-2 pb-2.5 font-normal">
                {t('knowledgeItems.wizard.confirm.action', { defaultValue: '操作' })}
              </th>
            </tr>
          </thead>
          <tbody data-testid="wizard-file-list">
            {entries.map((entry) => (
              <tr key={entry.uid} data-testid={`wizard-file-row-${entry.uid}`}>
                <td className="border-b border-[var(--color-border-subtle)] px-2 py-3 align-middle">
                  <span className="flex min-w-0 items-center gap-2">
                    <KnowledgeFileIcon name={entry.name} size={16} />
                    <span
                      className="truncate text-sm text-[var(--color-text-primary)]"
                      title={entry.name}
                    >
                      {entry.name}
                    </span>
                  </span>
                </td>
                <td className="border-b border-[var(--color-border-subtle)] px-2 py-3 align-middle">
                  {entry.uploadStatus === 'failed' ? (
                    <span className="flex items-center gap-2">
                      <span className="text-xs text-[var(--color-danger-strong)]">
                        {t('knowledgeItems.wizard.select.uploadFailed', {
                          defaultValue: '上传失败',
                        })}
                      </span>
                      <UiButton
                        type="button"
                        variant="link"
                        size="sm"
                        onClick={() => retryUpload(entry.uid)}
                      >
                        {t('knowledgeItems.list.retry', { defaultValue: '重试' })}
                      </UiButton>
                    </span>
                  ) : (
                    <span className="flex items-center gap-2.5">
                      <span className="h-1.5 max-w-[280px] flex-1 overflow-hidden rounded-full bg-[var(--color-surface-hover)]">
                        <span
                          className="block h-full rounded-full bg-[var(--color-success)] transition-[width]"
                          style={{ width: `${entry.uploadProgress}%` }}
                        />
                      </span>
                      <span className="min-w-[34px] shrink-0 text-xs tabular-nums text-[var(--color-text-muted)]">
                        {entry.uploadProgress}%
                      </span>
                    </span>
                  )}
                </td>
                <td className="border-b border-[var(--color-border-subtle)] px-2 py-3 align-middle text-xs text-[var(--color-text-muted)]">
                  {formatSize(entry.size)}
                </td>
                <td className="border-b border-[var(--color-border-subtle)] px-2 py-3 align-middle">
                  <UiButton
                    type="button"
                    variant="ghost"
                    iconOnly
                    size="sm"
                    aria-label={t('confirm.delete', { defaultValue: '删除' })}
                    title={t('confirm.delete', { defaultValue: '删除' })}
                    onClick={() => void removeFile(entry.uid)}
                  >
                    <Trash2 size={15} />
                  </UiButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}