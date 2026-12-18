import { useTranslation } from 'react-i18next';
import { AlertCircle, Loader2 } from '@/components/icons/modules';
import ChunkCard from '../ChunkCard';
import { statusColor } from '../../shared/statusColors';
import type { ImportWizardController } from './useImportWizard';

/** 与 useImportWizard 的 PREVIEW_LIMIT 保持一致（参考实现同口径）。 */
const PREVIEW_LIMIT = 10;

/** 第 3 步：数据预览 —— 左文件列表 + 右分块预览（最多展示 10 个）。 */
export default function StepPreview({
  wizard,
}: {
  wizard: ImportWizardController;
}) {
  const { t } = useTranslation();
  const { entries, activeUid, setActiveUid, previewFor, formatSize } = wizard;
  const active =
    entries.find((entry) => entry.uid === activeUid) ?? entries[0] ?? null;

  return (
    <div
      className="grid grid-cols-[240px_1fr] gap-4 min-h-[420px]"
      data-testid="wizard-preview"
    >
      <aside className="flex flex-col gap-1.5 border-r border-[var(--color-border)] pr-3">
        {entries.map((entry) => {
          const selected = active?.uid === entry.uid;
          return (
            <button
              key={entry.uid}
              type="button"
              onClick={() => {
                setActiveUid(entry.uid);
                if (entry.previewStatus === 'idle' && entry.item) {
                  void previewFor(entry.uid);
                }
              }}
              className={`flex flex-col gap-0.5 rounded-md px-2.5 py-2 text-left transition-colors ${
                selected
                  ? 'bg-[var(--color-surface-hover)]'
                  : 'hover:bg-[var(--color-surface-hover)]'
              }`}
            >
              <span className="truncate text-sm text-[var(--color-text-primary)]">
                {entry.name}
              </span>
              <span className="text-xs text-[var(--color-text-muted)]">
                {formatSize(entry.size)}
                {entry.preview?.total !== undefined &&
                  ` · ${t('knowledgeItems.wizard.preview.chunkCountShort', {
                    count: entry.preview.total,
                    defaultValue: '{{count}} 块',
                  })}`}
              </span>
            </button>
          );
        })}
      </aside>

      <section className="flex min-w-0 flex-col gap-3">
        <p className="m-0 text-xs text-[var(--color-text-muted)]">
          {t('knowledgeItems.wizard.preview.help', {
            defaultValue: '预览不写入知识库，可反复查看',
          })}
        </p>
        {(!active || !active.item) && (
          <p className="text-sm text-[var(--color-text-muted)] m-0">
            {t('knowledgeItems.wizard.preview.noFile', {
              defaultValue: '请选择一个文件查看分块',
            })}
          </p>
        )}

        {active?.previewStatus === 'loading' && (
          <p
            className="flex items-center gap-2 text-sm text-[var(--color-text-secondary)] m-0"
            data-testid="wizard-preview-loading"
          >
            <Loader2 size={14} className="animate-spin" aria-hidden="true" />
            {t('knowledgeItems.wizard.preview.loading', {
              defaultValue: '正在解析并预览分块…',
            })}
          </p>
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
                className="text-xs font-medium text-[var(--color-accent)] hover:underline"
              >
                {t('knowledgeItems.wizard.preview.retry', {
                  defaultValue: '重试预览',
                })}
              </button>
            </div>
          </div>
        )}

        {active?.previewStatus === 'ready' && active.preview && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2 text-xs text-[var(--color-text-muted)]">
              <span data-testid="wizard-preview-count">
                {t('knowledgeItems.wizard.preview.count', {
                  count: active.preview.total,
                  shown: PREVIEW_LIMIT,
                  defaultValue: '共 {{count}} 个分块，显示前 {{shown}} 个',
                })}
              </span>
              <span>·</span>
              <span>
                {t('knowledgeItems.wizard.preview.textLength', {
                  length: active.preview.textLength,
                  defaultValue: '原文 {{length}} 字符',
                })}
              </span>
            </div>
            {active.preview.chunks.length === 0 && (
              <p className="text-sm text-[var(--color-text-muted)] m-0">
                {t('knowledgeItems.chunks.empty', { defaultValue: '暂无分块' })}
              </p>
            )}
            {active.preview.chunks.map((chunk) => (
              <ChunkCard
                key={chunk.index}
                index={chunk.index}
                chunk={{
                  text: chunk.text,
                  tags: chunk.tags,
                  metadata: chunk.metadata,
                  enabled: true,
                }}
                statusOverride={{
                  label: t('knowledgeItems.wizard.preview.badge', {
                    defaultValue: '预览',
                  }),
                  color: statusColor('processing'),
                }}
                testId={`wizard-preview-chunk-${chunk.index}`}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
