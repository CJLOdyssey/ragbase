import { useTranslation } from 'react-i18next';
import { Loader2, Trash2, X } from '@/components/icons/modules';
import UiButton from '@/ui/button';
import KnowledgeFileIcon from '../KnowledgeFileIcon';
import { StatusPill } from '../../shared/list/badges';
import { statusColor } from '../../shared/statusColors';
import type { ImportWizardController } from './useImportWizard';
import type { WizardFileEntry } from './import_wizard_types';

function statusOf(
  entry: WizardFileEntry,
): { key: string; label: string; defaultValue: string; color: string } {
  if (entry.indexStatus === 'done') {
    return {
      key: 'done',
      label: 'knowledgeItems.wizard.confirm.done',
      defaultValue: '已完成',
      color: statusColor('indexed'),
    };
  }
  if (entry.indexStatus === 'failed') {
    return {
      key: 'failed',
      label: 'knowledgeItems.wizard.confirm.failed',
      defaultValue: '上传失败',
      color: statusColor('failed'),
    };
  }
  if (entry.indexStatus === 'skipped') {
    return {
      key: 'skipped',
      label: 'knowledgeItems.wizard.confirm.skipped',
      defaultValue: '无需索引',
      color: statusColor('disabled'),
    };
  }
  if (entry.indexStatus === 'canceled') {
    return {
      key: 'canceled',
      label: 'knowledgeItems.wizard.confirm.canceled',
      defaultValue: '已取消',
      color: statusColor('disabled'),
    };
  }
  if (entry.indexStatus === 'indexing') {
    return {
      key: 'indexing',
      label: 'knowledgeItems.wizard.confirm.indexing',
      defaultValue: '上传中',
      color: statusColor('processing'),
    };
  }
  return {
    key: 'waiting',
    label: 'knowledgeItems.wizard.confirm.waiting',
    defaultValue: '等待中',
    color: statusColor('disabled'),
  };
}

/** 第 4 步：确认上传 —— 等待中 / 上传中 / 已完成，上传中操作按钮变为 ✕ 可取消。 */
export default function StepConfirm({
  wizard,
}: {
  wizard: ImportWizardController;
}) {
  const { t } = useTranslation();
  const { entries, cancelUpload, removeFile } = wizard;

  return (
    <div className="px-6 py-5" data-testid="wizard-confirm">
      <div className="grid grid-cols-[minmax(0,1fr)_220px_120px] items-center gap-3 rounded-lg border-b border-[var(--color-border-subtle)] bg-transparent px-4 h-[46px] text-sm font-semibold text-[var(--color-text-primary)]">
        <span>{t('knowledgeItems.wizard.confirm.source', { defaultValue: '来源名' })}</span>
        <span>{t('knowledgeItems.wizard.confirm.status', { defaultValue: '状态' })}</span>
        <span>{t('knowledgeItems.wizard.confirm.action', { defaultValue: '操作' })}</span>
      </div>
      <div data-testid="wizard-confirm-rows">
        {entries.map((entry) => {
          const status = statusOf(entry);
          const indexing = status.key === 'indexing';
          return (
            <div
              key={entry.uid}
              data-testid={`wizard-confirm-row-${entry.uid}`}
              className="grid min-h-[62px] grid-cols-[minmax(0,1fr)_220px_120px] items-center gap-3 border-b border-[var(--color-border-subtle)] px-4"
            >
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="flex min-w-0 items-center gap-2">
                  <KnowledgeFileIcon name={entry.name} size={16} />
                  <span
                    className="truncate text-sm text-[var(--color-text-primary)]"
                    title={entry.name}
                  >
                    {entry.name}
                  </span>
                </span>
                {entry.indexError && (
                  <span
                    className="line-clamp-2 break-words text-xs text-[var(--color-danger-strong)]"
                    title={entry.indexError}
                  >
                    {entry.indexError}
                  </span>
                )}
              </span>
              <span className="flex items-center gap-2">
                {indexing && (
                  <Loader2
                    size={13}
                    className="animate-spin text-[var(--color-text-muted)]"
                    aria-hidden="true"
                  />
                )}
                <StatusPill
                  label={t(status.label, { defaultValue: status.defaultValue })}
                  color={status.color}
                  testId={`wizard-confirm-status-${entry.uid}`}
                />
              </span>
              <span>
                {indexing ? (
                  <UiButton
                    type="button"
                    variant="ghost"
                    iconOnly
                    size="sm"
                    className="bg-[var(--color-surface-hover)]"
                    aria-label={t('knowledgeItems.wizard.confirm.cancel', {
                      defaultValue: '取消上传',
                    })}
                    title={t('knowledgeItems.wizard.confirm.cancel', {
                      defaultValue: '取消上传',
                    })}
                    data-testid={`wizard-confirm-cancel-${entry.uid}`}
                    onClick={() => cancelUpload(entry.uid)}
                  >
                    <X size={14} />
                  </UiButton>
                ) : (
                  <UiButton
                    type="button"
                    variant="ghost"
                    iconOnly
                    size="sm"
                    className="bg-[var(--color-surface-hover)]"
                    aria-label={t('confirm.delete', { defaultValue: '删除' })}
                    title={t('confirm.delete', { defaultValue: '删除' })}
                    data-testid={`wizard-confirm-remove-${entry.uid}`}
                    onClick={() => void removeFile(entry.uid)}
                  >
                    <Trash2 size={15} />
                  </UiButton>
                )}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}