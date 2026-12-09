import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { MonitoringThresholds } from '../../types/monitoring';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';
import MobileModal from '../shared/MobileModal';

export interface MonitoringSettingsModalProps {
  open: boolean;
  /** 当前生效阈值；打开时作为表单初值。 */
  thresholds: MonitoringThresholds;
  /** 系统默认值，用于“恢复默认”与提示。 */
  defaults: MonitoringThresholds;
  /** 非管理员只读。 */
  canEdit: boolean;
  saving: boolean;
  error?: string | null;
  onClose: () => void;
  onSave: (next: MonitoringThresholds) => void;
}

interface FormState {
  emptyPct: string;
  p95Ms: string;
  goodPct: string;
}

function toForm(thresholds: MonitoringThresholds): FormState {
  return {
    emptyPct: String(thresholds.max_empty_recall_pct),
    p95Ms: String(thresholds.max_p95_latency_ms),
    goodPct: String(Math.round(thresholds.min_good_ratio * 100)),
  };
}

/**
 * 质量阈值设置：空召回率、P95 延迟 SLO、最低好评率。
 *
 * 阈值只影响健康分、告警与图表阈值线；不会重写历史日志。
 * 保存成功后由父组件重新拉取 summary/timeseries，图表立即换线。
 */
export default function MonitoringSettingsModal({
  open,
  thresholds,
  defaults,
  canEdit,
  saving,
  error,
  onClose,
  onSave,
}: MonitoringSettingsModalProps) {
  const { t } = useTranslation();
  const [form, setForm] = useState<FormState>(() => toForm(thresholds));
  const [localError, setLocalError] = useState<string | null>(null);

  const submit = () => {
    const emptyPct = Number(form.emptyPct);
    const p95Ms = Number(form.p95Ms);
    const goodPct = Number(form.goodPct);
    if (
      !Number.isFinite(emptyPct) ||
      emptyPct < 0 ||
      emptyPct > 100 ||
      !Number.isFinite(p95Ms) ||
      p95Ms < 1 ||
      p95Ms > 60000 ||
      !Number.isFinite(goodPct) ||
      goodPct < 0 ||
      goodPct > 100
    ) {
      setLocalError(
        t('monitoring.settingsInvalid', {
          defaultValue: '请填写合法范围：空召回 0–100%、P95 1–60000ms、好评率 0–100%。',
        }),
      );
      return;
    }
    setLocalError(null);
    onSave({
      max_empty_recall_pct: emptyPct,
      max_p95_latency_ms: Math.round(p95Ms),
      min_good_ratio: goodPct / 100,
    });
  };

  const reset = () => {
    setForm(toForm(defaults));
    setLocalError(null);
  };

  return (
    <MobileModal
      open={open}
      onClose={onClose}
      mode="sheet"
      title={t('monitoring.settingsTitle', { defaultValue: '质量阈值设置' })}
      width={520}
      footer={
        <>
          <UiButton
            type="button"
            className="px-3 py-2 rounded-lg border border-[var(--color-border)] bg-transparent text-sm text-[var(--color-text-secondary)]"
            onClick={onClose}
            disabled={saving}
          >
            {t('monitoring.settingsClose', { defaultValue: '关闭' })}
          </UiButton>
          {canEdit ? (
            <>
              <UiButton
                type="button"
                className="px-3 py-2 rounded-lg border border-[var(--color-border)] bg-transparent text-sm text-[var(--color-text-secondary)]"
                onClick={reset}
                disabled={saving}
              >
                {t('monitoring.settingsReset', { defaultValue: '恢复默认' })}
              </UiButton>
              <UiButton
                type="button"
                className="px-4 py-2 rounded-lg border-none bg-[var(--color-accent)] text-sm font-medium text-[var(--color-text-on-accent)] disabled:opacity-60"
                onClick={submit}
                disabled={saving}
              >
                {saving
                  ? t('confirm.saving', { defaultValue: '保存中…' })
                  : t('confirm.confirm', { defaultValue: '保存' })}
              </UiButton>
            </>
          ) : null}
        </>
      }
    >
      <div className="flex flex-col gap-4 text-sm text-[var(--color-text-primary)]">
        <p className="m-0 text-xs leading-5 text-[var(--color-text-muted)]">
          {t('monitoring.settingsDesc', {
            defaultValue:
              '阈值会同时驱动健康分、告警与图表阈值线；只影响展示口径，不重写历史日志。',
          })}
        </p>

        <label className="flex flex-col gap-1">
          <span className="font-medium">
            {t('monitoring.thresholdEmptyPct', {
              defaultValue: '空召回率上限（%）',
            })}
          </span>
          <UiInput
            type="number"
            min={0}
            max={100}
            step={1}
            value={form.emptyPct}
            disabled={!canEdit}
            onChange={(event) =>
              setForm((prev) => ({ ...prev, emptyPct: event.target.value }))
            }
            data-testid="threshold-empty-pct"
          />
          <span className="text-xs text-[var(--color-text-muted)]">
            {t('monitoring.settingsDefaultHint', {
              value: defaults.max_empty_recall_pct,
              defaultValue: `默认 ${defaults.max_empty_recall_pct}%`,
            })}
          </span>
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-medium">
            {t('monitoring.thresholdP95', {
              defaultValue: 'P95 延迟 SLO（毫秒）',
            })}
          </span>
          <UiInput
            type="number"
            min={1}
            max={60000}
            step={100}
            value={form.p95Ms}
            disabled={!canEdit}
            onChange={(event) =>
              setForm((prev) => ({ ...prev, p95Ms: event.target.value }))
            }
            data-testid="threshold-p95-ms"
          />
          <span className="text-xs text-[var(--color-text-muted)]">
            {t('monitoring.settingsDefaultP95', {
              value: defaults.max_p95_latency_ms,
              defaultValue: `默认 ${defaults.max_p95_latency_ms}ms（8s）`,
            })}
          </span>
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-medium">
            {t('monitoring.thresholdGoodPct', {
              defaultValue: '最低好评率（%）',
            })}
          </span>
          <UiInput
            type="number"
            min={0}
            max={100}
            step={1}
            value={form.goodPct}
            disabled={!canEdit}
            onChange={(event) =>
              setForm((prev) => ({ ...prev, goodPct: event.target.value }))
            }
            data-testid="threshold-good-pct"
          />
          <span className="text-xs text-[var(--color-text-muted)]">
            {t('monitoring.settingsDefaultGood', {
              value: Math.round(defaults.min_good_ratio * 100),
              defaultValue: `默认 ${Math.round(defaults.min_good_ratio * 100)}%`,
            })}
          </span>
        </label>

        {!canEdit ? (
          <p className="m-0 rounded-lg bg-[var(--color-surface-raised)] p-3 text-xs text-[var(--color-text-muted)]">
            {t('monitoring.settingsReadOnly', {
              defaultValue: '当前账号为审计角色，只能查看阈值，修改请联系管理员。',
            })}
          </p>
        ) : null}
        {localError || error ? (
          <p className="m-0 text-xs text-[var(--color-danger,#dc2626)]" role="alert">
            {localError || error}
          </p>
        ) : null}
      </div>
    </MobileModal>
  );
}
