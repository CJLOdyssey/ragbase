import { RotateCcw } from '@/components/icons/modules';
import ToggleSwitch from '@/components/shared/ToggleSwitch';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';
import UiSelect from '@/ui/select';
import type { useTranslation } from 'react-i18next';
import type { SettingField } from './settingsSchema';
import type { Settings } from '../../contexts/SettingsContext';

interface Props {
  field: SettingField;
  value: Settings[keyof Settings];
  modified: boolean;
  /** 搜索跳转后的短暂高亮，帮助用户在长列表里定位命中项。 */
  highlight?: boolean;
  t: ReturnType<typeof useTranslation>['t'];
  onChange: (value: string | number | boolean) => void;
  onReset: () => void;
}

const controlWrap = 'flex shrink-0 items-center gap-2';
const selectClass =
  'h-[34px] min-w-[140px] max-w-[46vw] cursor-pointer rounded-[var(--radius-btn)] border border-[var(--color-border)] bg-[var(--color-surface-raised)] px-3 pr-2 text-sm text-[var(--color-text-primary)] focus:border-[var(--color-accent)] focus:outline-none';

export default function SettingsRow({
  field,
  value,
  modified,
  highlight = false,
  t,
  onChange,
  onReset,
}: Props) {
  const labelId = `setting-label-${field.key}`;

  function renderControl() {
    switch (field.type) {
      case 'toggle':
        return (
          <ToggleSwitch
            checked={Boolean(value)}
            label={t(field.labelKey)}
            onChange={(checked) => onChange(checked)}
          />
        );

      case 'select':
        return (
          <UiSelect
            className={selectClass}
            aria-labelledby={labelId}
            value={String(value)}
            onChange={(event) => onChange(event.target.value)}
          >
            {field.options.map((option) => (
              <option key={option.value} value={option.value}>
                {t(option.labelKey)}
              </option>
            ))}
          </UiSelect>
        );

      case 'swatches':
        return (
          <div
            role="group"
            aria-labelledby={labelId}
            className="flex items-center gap-2.5"
          >
            {field.options.map((option) => {
              const active = value === option.value;
              return (
                <UiButton
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  aria-label={t(option.labelKey)}
                  title={t(option.labelKey)}
                  onClick={() => onChange(option.value)}
                  style={{ backgroundColor: option.color }}
                  className={`grid h-[22px] w-[22px] place-items-center rounded-full text-white transition-transform hover:scale-110 ${
                    active
                      ? 'ring-2 ring-[var(--color-surface-raised)] ring-offset-2 ring-offset-[var(--color-text-secondary)]'
                      : 'ring-1 ring-inset ring-white/15'
                  }`}
                >
                  {active && (
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="h-3 w-3"
                      aria-hidden="true"
                    >
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                  )}
                </UiButton>
              );
            })}
          </div>
        );

      case 'range': {
        const numeric = Number(value);
        const percent = ((numeric - field.min) / (field.max - field.min)) * 100;
        return (
          <div className={controlWrap}>
            <UiInput
              type="range"
              min={field.min}
              max={field.max}
              step={field.step}
              value={numeric}
              aria-labelledby={labelId}
              onChange={(event) => onChange(Number(event.target.value))}
              style={{
                background: `linear-gradient(to right, var(--color-accent) 0%, var(--color-accent) ${percent}%, var(--color-surface-hover) ${percent}%, var(--color-surface-hover) 100%)`,
              }}
              className="h-1.5 w-[120px] cursor-pointer appearance-none rounded-[3px] accent-[var(--color-accent)]"
            />
            <span className="min-w-[38px] text-right text-sm font-semibold text-[var(--color-text-secondary)]">
              {numeric}
              {field.unit ?? ''}
            </span>
          </div>
        );
      }

      default:
        return null;
    }
  }

  return (
    <div
      data-setting={field.key}
      className={`settings-row flex items-center justify-between gap-6 rounded-[var(--radius-btn)] px-2 py-3 transition-colors ${
        highlight
          ? 'bg-[color-mix(in_srgb,var(--color-accent)_10%,transparent)] ring-1 ring-[color-mix(in_srgb,var(--color-accent)_35%,transparent)]'
          : ''
      }`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <label
            id={labelId}
            className="text-sm text-[var(--color-text-primary)]"
          >
            {t(field.labelKey)}
          </label>
          <UiButton
            type="button"
            onClick={onReset}
            aria-label={t('settings.reset')}
            title={t('settings.reset')}
            className={`settings-reset grid h-[18px] w-[18px] place-items-center rounded text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-primary)] ${
              modified ? 'is-visible' : ''
            }`}
          >
            <RotateCcw size={12} />
          </UiButton>
        </div>
        <p className="mt-0.5 text-xs leading-relaxed text-[var(--color-text-muted)]">
          {t(field.descKey)}
        </p>
      </div>
      {renderControl()}
    </div>
  );
}
