import { useTranslation } from 'react-i18next';
import { Loader2 } from '@/components/icons/modules';
import UiButton from '@/ui/button';
import { StatusPill } from '../../shared/list/badges';
import { statusColor } from '../../shared/statusColors';
import type { ImportWizardController } from './useImportWizard';
import type { WizardFileEntry } from './import_wizard_types';

function statusOf(
  entry: WizardFileEntry,
): { key: string; label: string; color: string } {
  if (entry.indexStatus === 'done') {
    return { key: 'done', label: 'confirm.done', color: statusColor('indexed') };
  }
  if (entry.indexStatus === 'failed') {
    return { key: 'failed', label: 'confirm.failed', color: statusColor('failed') };
  }
  if (entry.indexStatus === 'skipped') {
    return {
      key: 'skipped',
      label: 'confirm.skipped',
      color: statusColor('disabled'),
    };
  }
  if (entry.indexStatus === 'indexing') {
    return {
      key: 'indexing',
      label: 'confirm.indexing',
      color: statusColor('processing'),
    };
  }
  return { key: 'waiting', label: 'confirm.waiting', color: statusColor('pending') };
}

/** 第 4 步：确认上传 —— 展示等待中状态，点「开始上传」批量触发索引。 */
export default function StepConfirm({
  wizard,
}: {
  wizard: ImportWizardController;
}) {
  const { t } = useTranslation();
  const { entries, started, formatSize } = wizard;

  return (
    <div className="flex flex-col gap-3" data-testid="wizard-confirm">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="text-left text-xs text-[var(--color-text-muted)]">
            <th className="border-b border-[var(--color-border)] py-2 font-medium">
              {t('knowledgeItems.wizard.confirm.source', {
                defaultValue: '来源名',
              })}
            </th>
            <th className="border-b border-[var(--color-border)] py-2 font-medium">
              {t('knowledgeItems.wizard.confirm.size', { defaultValue: '大小' })}
            </th>
            <th className="border-b border-[var(--color-border)] py-2 font-medium">
              {t('knowledgeItems.wizard.confirm.status', {
                defaultValue: '状态',
              })}
            </th>
            <th className="border-b border-[var(--color-border)] py-2 font-medium">
              {t('knowledgeItems.wizard.confirm.action', {
                defaultValue: '操作',
              })}
            </th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => {
            const status = statusOf(entry);
            return (
              <tr key={entry.uid} data-testid={`wizard-confirm-row-${entry.uid}`}>
                <td className="border-b border-[var(--color-border)] py-2.5 pr-3">
                  <span className="block truncate max-w-[360px] text-[var(--color-text-primary)]">
                    {entry.name}
                  </span>
                  {entry.indexError && (
                    <span className="block text-xs text-[var(--color-danger-strong)]">
                      {entry.indexError}
                    </span>
                  )}
                </td>
                <td className="border-b border-[var(--color-border)] py-2.5 pr-3 text-[var(--color-text-secondary)]">
                  {formatSize(entry.size)}
                </td>
                <td className="border-b border-[var(--color-border)] py-2.5">
                  <span className="inline-flex items-center gap-1.5">
                    {status.key === 'indexing' &&
                      (started ? (
                        <Loader2
                          size={12}
                          className="animate-spin text-[var(--color-text-muted)]"
                          aria-hidden="true"
                        />
                      ) : null)}
                    <StatusPill
                      label={t(`knowledgeItems.wizard.${status.label}`, {
                        defaultValue:
                          status.key === 'waiting'
                            ? '排队中'
                            : status.key === 'indexing'
                              ? '处理中'
                              : status.key === 'done'
                                ? '可检索'
                                : status.key === 'skipped'
                                  ? '无需索引'
                                  : '索引失败',
                      })}
                      color={status.color}
                      testId={`wizard-confirm-status-${entry.uid}`}
                    />
                    {status.key === 'indexing' &&
                      typeof entry.indexPercentage === 'number' && (
                        <span className="text-xs tabular-nums text-[var(--color-text-muted)]">
                          {entry.indexPercentage}%
                        </span>
                      )}
                  </span>
                </td>
                <td className="border-b border-[var(--color-border)] py-2.5">
                  <UiButton
                    type="button"
                    variant="link"
                    size="sm"
                    disabled={started}
                    onClick={() => void wizard.removeFile(entry.uid)}
                  >
                    {t('confirm.delete', { defaultValue: '删除' })}
                  </UiButton>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
