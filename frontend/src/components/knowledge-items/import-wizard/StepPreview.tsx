import { useTranslation } from 'react-i18next';
import { AlertCircle, Loader2 } from '@/components/icons/modules';
import ChunkCard from '../ChunkCard';
import KnowledgeFileIcon from '../KnowledgeFileIcon';
import { statusColor } from '../../shared/statusColors';
import type { ImportWizardController } from './useImportWizard';
import { formatParseEngine } from './import_wizard_types';

/** 与 useImportWizard 的 PREVIEW_LIMIT 保持一致（参考实现同口径）。 */
const PREVIEW_LIMIT = 10;

/** 第 3 步：数据预览 —— 左文件列表 + 右分块预览（最多展示 10 个）。 */
export default function StepPreview({
  wizard,
}: {
  wizard: ImportWizardController;
}) {
  const { t } = useTranslation();
  const { entries, activeUid, setActiveUid, previewFor } = wizard;
  const active = entries.find((entry) => entry.uid === activeUid) ?? null;
  const count = active?.previewStatus === 'ready' && active.preview
    ? active.preview.total
    : 0;

  return (
    <div
      className="grid min-h-[520px] grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]"
      data-testid="wizard-preview"
    >
      <aside className="flex min-w-0 flex-col border-r border-[var(--color-border)]">
        <div className="px-6 pb-3 pt-5">
          <h2 className="m-0 text-sm font-semibold text-[var(--color-text-primary)]">
            {t('knowledgeItems.wizard.preview.fileList', { defaultValue: '文件列表' })}
          </h2>
        </div>
        <div className="flex flex-col gap-1 px-4 pb-5">
          {entries.map((entry) => {
            const selected = active?.uid === entry.uid;
            return (
              <button
                key={entry.uid}
                type="button"
                data-testid={`wizard-preview-file-${entry.uid}`}
                aria-pressed={selected}
                onClick={() => {
                  setActiveUid(entry.uid);
                  if (entry.item) void previewFor(entry.uid);
                }}
                className={`flex min-w-0 items-center gap-2 rounded-lg border px-3 py-3 text-left transition-colors cursor-pointer ${
                  selected
                    ? 'border-[var(--color-accent)] bg-[var(--color-accent-tint)]'
                    : 'border-transparent hover:bg-[var(--color-surface-hover)]'
                }`}
              >
                <KnowledgeFileIcon name={entry.name} size={16} />
                <span className="truncate text-sm text-[var(--color-text-primary)]" title={entry.name}>
                  {entry.name}
                </span>
              </button>
            );
          })}
        </div>
      </aside>

      <section className="flex min-w-0 flex-col">
        <div className="flex items-center gap-3 px-6 pb-3 pt-5">
          <h2 className="m-0 text-sm font-semibold text-[var(--color-text-primary)]">
            {t('knowledgeItems.wizard.preview.chunkPreview', { defaultValue: '分块预览' })}
          </h2>
          {active?.previewStatus === 'ready' && active.preview?.parseEngine && (
            <span
              className="rounded-full bg-[var(--color-surface-hover)] px-2 py-0.5 text-[11px] text-[var(--color-text-muted)]"
              data-testid="wizard-preview-engine"
              title="解析引擎"
            >
              {formatParseEngine(active.preview.parseEngine)}
            </span>
          )}
          <span
            className="ml-auto text-xs text-[var(--color-text-muted)]"
            data-testid="wizard-preview-count"
          >
            {t('knowledgeItems.wizard.preview.count', {
              count,
              shown: PREVIEW_LIMIT,
              defaultValue: '共 {{count}} 个分块，最多展示 {{shown}} 个',
            })}
          </span>
        </div>

        <div className="flex min-h-0 flex-1 flex-col px-6 pb-6">
          {(!active || active.previewStatus === 'idle') && (
            <div
              className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-xs text-[var(--color-text-muted)]"
              data-testid="wizard-preview-empty"
            >
              <span
                aria-hidden="true"
                className="flex h-11 w-11 items-center justify-center rounded-full border border-dashed border-[var(--color-border-strong)] text-[var(--color-text-subtle)]"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                  <rect x="3" y="4" width="18" height="6" rx="1.6" />
                  <rect x="3" y="14" width="18" height="6" rx="1.6" />
                </svg>
              </span>
              <span>
                {t('knowledgeItems.wizard.preview.emptyTip', {
                  defaultValue: '点击左侧文件后进行预览',
                })}
              </span>
            </div>
          )}

          {active?.previewStatus === 'loading' && (
            <div
              className="flex flex-1 items-center justify-center py-16"
              data-testid="wizard-preview-loading"
            >
              <Loader2
                size={22}
                className="animate-spin text-[var(--color-accent)]"
                aria-hidden="true"
              />
            </div>
          )}

          {active?.previewStatus === 'error' && (
            <div
              className="flex flex-col gap-2 rounded-lg border border-[var(--color-danger)] px-3 py-2.5"
              role="alert"
              data-testid="wizard-preview-error"
            >
              <span className="flex items-center gap-1.5 text-sm text-[var(--color-danger-strong)]">
                <AlertCircle size={14} aria-hidden="true" />
                {t('knowledgeItems.wizard.preview.failed', {
                  defaultValue: '文档解析失败，文件内容无法正常读取',
                })}
              </span>
              <span className="text-xs text-[var(--color-text-muted)]">
                {active.previewError}
              </span>
              <div>
                <button
                  type="button"
                  data-testid="wizard-preview-retry"
                  onClick={() => void previewFor(active.uid)}
                  className="cursor-pointer border-none bg-transparent p-0 text-xs font-medium text-[var(--color-accent)] hover:underline"
                >
                  {t('knowledgeItems.wizard.preview.retry', { defaultValue: '重试预览' })}
                </button>
              </div>
            </div>
          )}

          {active?.previewStatus === 'ready' && active.preview && (
            <div className="flex flex-col gap-2.5">
              {active.preview.chunks.length === 0 && (
                <p className="m-0 text-sm text-[var(--color-text-muted)]">
                  {t('knowledgeItems.chunks.empty', { defaultValue: '暂无分块' })}
                </p>
              )}
              {active.preview.chunks.map((chunk) => (
                <div
                  key={chunk.index}
                  className="rounded-xl transition-all hover:-translate-y-px hover:shadow-md hover:ring-2 hover:ring-[var(--color-accent)]/25"
                >
                  <ChunkCard
                    index={chunk.index}
                    chunk={{
                      text: chunk.text,
                      tags: chunk.tags,
                      metadata: chunk.metadata,
                      enabled: true,
                    }}
                    className="bg-[var(--color-surface)]"
                    statusOverride={{
                      label: t('knowledgeItems.wizard.preview.badge', {
                        defaultValue: '预览',
                      }),
                      color: statusColor('processing'),
                    }}
                    testId={`wizard-preview-chunk-${chunk.index}`}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}