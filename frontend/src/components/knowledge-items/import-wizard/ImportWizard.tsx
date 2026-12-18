import { useTranslation } from 'react-i18next';
import { ArrowLeft, Check } from '@/components/icons/modules';
import UiButton from '@/ui/button';
import StepSelectFiles from './StepSelectFiles';
import StepParseConfig from './StepParseConfig';
import StepPreview from './StepPreview';
import StepConfirm from './StepConfirm';
import { WIZARD_STEPS } from './import_wizard_types';
import type { ImportWizardController } from './useImportWizard';

interface ImportWizardProps {
  wizard: ImportWizardController;
}

/**
 * 文件导入四步向导的页面主体：返回条 + 步骤条 + 卡片内容 + 卡片底部操作。
 *
 * 四步固定顺序（选择文件 → 参数设置 → 数据预览 → 确认上传）；
 * 第 1 步底部按钮合并展示「共 N 个文件 | 下一步」，其余步骤只显示动作本身。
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
    close,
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

  const summary = t('knowledgeItems.wizard.footer.summary', {
    count: entries.length,
    defaultValue: '共 {{count}} 个文件',
  });

  const actionLabel =
    step === 4
      ? allSettled
        ? t('knowledgeItems.wizard.footer.done', { defaultValue: '完成' })
        : pending || started
          ? t('knowledgeItems.wizard.footer.uploading', { defaultValue: '上传中…' })
          : t('knowledgeItems.wizard.footer.start', { defaultValue: '开始上传' })
      : t('knowledgeItems.wizard.footer.next', { defaultValue: '下一步' });

  // 第 1 步与第 4 步把文件数拼进主按钮：「共 N 个文件 | 下一步 / 开始上传」。
  const showSummaryInButton =
    step === 1 || (step === 4 && !allSettled && !pending && !started);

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

  const onBack = () => {
    if (step === 1) {
      close();
      return;
    }
    goBack();
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto px-4 py-3" data-testid="wizard-page">
      <div className="flex w-full flex-col gap-2.5">
        <div>
          <UiButton
            type="button"
            variant="secondary"
            size="sm"
            data-testid="wizard-back"
            leadingIcon={<ArrowLeft size={14} aria-hidden="true" />}
            onClick={onBack}
          >
            {step === 1
              ? t('knowledgeItems.wizard.footer.exit', { defaultValue: '退出' })
              : t('knowledgeItems.wizard.footer.back', { defaultValue: '上一步' })}
          </UiButton>
        </div>

        <ol
          className="m-0 flex list-none items-center gap-2.5 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface)] px-4 py-3"
          data-testid="wizard-steps"
        >
          {WIZARD_STEPS.map((item, index) => {
            const done = step > item.step;
            const active = step === item.step;
            return (
              <li key={item.step} className="flex flex-1 items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-medium ${
                    done || active
                      ? 'bg-[var(--color-accent)] text-[var(--color-text-on-accent)]'
                      : 'border border-[var(--color-border-strong)] text-[var(--color-text-muted)]'
                  }`}
                >
                  {done ? <Check size={12} /> : item.step}
                </span>
                <span
                  className={`text-xs whitespace-nowrap ${
                    active || done
                      ? 'text-[var(--color-text-primary)]'
                      : 'text-[var(--color-text-muted)]'
                  }`}
                >
                  {t(item.labelKey, { defaultValue: '' })}
                </span>
                {index < WIZARD_STEPS.length - 1 && (
                  <span
                    aria-hidden="true"
                    className={`h-px flex-1 ${
                      step > item.step
                        ? 'bg-[var(--color-accent)]'
                        : 'bg-[var(--color-border)]'
                    }`}
                  />
                )}
              </li>
            );
          })}
        </ol>

        <div className="rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface)]">
          {step === 1 && <StepSelectFiles wizard={wizard} />}
          {step === 2 && <StepParseConfig wizard={wizard} />}
          {step === 3 && <StepPreview wizard={wizard} />}
          {step === 4 && <StepConfirm wizard={wizard} />}

          <div className="flex items-center justify-end rounded-b-xl border-t border-[var(--color-border-subtle)] bg-[var(--color-surface)] px-6 py-3">
            <UiButton
              type="button"
              variant="primary"
              data-testid="wizard-primary"
              disabled={!canGoNext || (step === 4 && (pending || (started && !allSettled)))}
              loading={step === 4 && pending}
              onClick={onPrimary}
            >
              {showSummaryInButton ? (
                <>
                  <span data-testid="wizard-summary">{summary}</span>
                  <span aria-hidden="true">|</span>
                  <span>{actionLabel}</span>
                </>
              ) : step === 4 && started && !allSettled && !pending ? (
                t('knowledgeItems.wizard.footer.close', { defaultValue: '关闭' })
              ) : (
                actionLabel
              )}
            </UiButton>
          </div>
        </div>
      </div>
    </div>
  );
}