import { useTranslation } from 'react-i18next';
import { Check } from '@/components/icons/modules';
import UiButton from '@/ui/button';
import StepSelectFiles from './StepSelectFiles';
import StepParseConfig from './StepParseConfig';
import StepPreview from './StepPreview';
import StepConfirm from './StepConfirm';
import { WIZARD_STEPS, type WizardStep } from './import_wizard_types';
import type { ImportWizardController } from './useImportWizard';

interface ImportWizardProps {
  wizard: ImportWizardController;
}

/**
 * 文件导入四步向导的页面主体（无弹窗外壳）：步骤条 + 可滚动内容 + 吸底操作。
 *
 * 与参考实现对齐：四步固定顺序（选择文件 → 参数设置 → 数据预览 → 确认上传），
 * 已完成步骤可回退；数据预览允许跳过（预览非强制）。
 */
export default function ImportWizard({ wizard }: ImportWizardProps) {
  const { t } = useTranslation();
  const {
    step,
    entries,
    started,
    pending,
    allSettled,
    goNext,
    goBack,
    startUpload,
    stats,
    finish,
  } = wizard;

  const hasEntries = entries.length > 0;
  const uploading = stats.uploading > 0;
  // 第 1 步要求至少有一个文件上传成功：全部失败时不能进入后续步骤，
  // 否则预览/索引只能面对空条目，用户会误以为流程正常而卡在最后。
  const hasUploaded = entries.some((entry) => entry.uploadStatus === 'uploaded');
  const canGoNext =
    step === 1 ? hasEntries && hasUploaded && !uploading : true;

  const primaryLabel =
    step === 4
      ? allSettled
        ? t('knowledgeItems.wizard.footer.done', { defaultValue: '完成' })
        : pending || started
          ? t('knowledgeItems.wizard.footer.uploading', {
              defaultValue: '上传中…',
            })
          : t('knowledgeItems.wizard.footer.start', {
              count: entries.length,
              defaultValue: '开始上传',
            })
      : t('knowledgeItems.wizard.footer.next', { defaultValue: '下一步' });

  const onPrimary = () => {
    if (step < 4) {
      void goNext();
      return;
    }
    if (allSettled) {
      finish();
      return;
    }
    if (!started) void startUpload();
  };

  const titleForStep: Record<WizardStep, string> = {
    1: t('knowledgeItems.wizard.titles.select', { defaultValue: '选择文件' }),
    2: t('knowledgeItems.wizard.titles.config', { defaultValue: '参数设置' }),
    3: t('knowledgeItems.wizard.titles.preview', { defaultValue: '数据预览' }),
    4: t('knowledgeItems.wizard.titles.confirm', { defaultValue: '确认上传' }),
  };

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="wizard-page">
      <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5">
        <div className="mx-auto flex w-full max-w-[880px] flex-col gap-5">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-[var(--color-text-primary)]">
              {titleForStep[step]}
            </span>
            <span className="text-xs text-[var(--color-text-muted)]">
              {t('knowledgeItems.wizard.title', { defaultValue: '导入文件' })}
            </span>
          </div>

          <ol
            className="flex items-center gap-2 m-0 p-0 list-none rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-raised)] px-4 py-3"
            data-testid="wizard-steps"
          >
            {WIZARD_STEPS.map((item, index) => {
              const done = step > item.step;
              const active = step === item.step;
              return (
                <li key={item.step} className="flex flex-1 items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-medium ${
                      done
                        ? 'bg-[var(--color-accent)] text-[var(--color-text-on-accent)]'
                        : active
                          ? 'border border-[var(--color-accent)] text-[var(--color-accent)]'
                          : 'border border-[var(--color-border)] text-[var(--color-text-muted)]'
                    }`}
                  >
                    {done ? <Check size={13} /> : item.step}
                  </span>
                  <span
                    className={`text-xs whitespace-nowrap ${
                      active
                        ? 'font-medium text-[var(--color-text-primary)]'
                        : 'text-[var(--color-text-muted)]'
                    }`}
                  >
                    {t(item.labelKey, { defaultValue: '' })}
                  </span>
                  {index < WIZARD_STEPS.length - 1 && (
                    <span
                      aria-hidden="true"
                      className="h-px flex-1 bg-[var(--color-border)]"
                    />
                  )}
                </li>
              );
            })}
          </ol>

          {step === 1 && <StepSelectFiles wizard={wizard} />}
          {step === 2 && <StepParseConfig wizard={wizard} />}
          {step === 3 && <StepPreview wizard={wizard} />}
          {step === 4 && <StepConfirm wizard={wizard} />}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 border-t border-[var(--color-border)] bg-[var(--color-surface)] px-6 py-3">
        <span
          className="mr-auto text-xs text-[var(--color-text-muted)]"
          data-testid="wizard-summary"
        >
          {t('knowledgeItems.wizard.footer.summary', {
            count: entries.length,
            defaultValue: '共 {{count}} 个文件',
          })}
        </span>
        {step > 1 && !started && (
          <UiButton type="button" variant="secondary" onClick={goBack}>
            {t('knowledgeItems.wizard.footer.back', { defaultValue: '上一步' })}
          </UiButton>
        )}
        <UiButton
          type="button"
          variant="primary"
          data-testid="wizard-primary"
          disabled={!canGoNext || (step === 4 && (pending || (started && !allSettled)))}
          loading={step === 4 && pending}
          onClick={onPrimary}
        >
          {step === 4 && started && !allSettled && !pending
            ? t('knowledgeItems.wizard.footer.close', { defaultValue: '关闭' })
            : primaryLabel}
        </UiButton>
      </div>
    </div>
  );
}
