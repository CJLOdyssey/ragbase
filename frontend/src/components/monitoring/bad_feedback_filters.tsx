import UiButton from '@/ui/button';
import { useTranslation } from 'react-i18next';
import type { ReviewRootCause, ReviewStatus } from '../../types/monitoring';

export const CAUSES: Array<{ value: ReviewRootCause; key: string }> = [
  { value: 'retrieval_miss', key: 'causeRetrievalMiss' },
  { value: 'wrong_answer', key: 'causeWrongAnswer' },
  { value: 'bad_format', key: 'causeBadFormat' },
  { value: 'other', key: 'causeOther' },
];

export const STATUS_FILTERS: Array<{
  value: ReviewStatus | 'all';
  key: string;
}> = [
  { value: 'pending', key: 'statusPending' },
  { value: 'resolved', key: 'statusResolved' },
  { value: 'dismissed', key: 'statusDismissed' },
  { value: 'all', key: 'filterAll' },
];

export function causeLabel(cause: ReviewRootCause): string {
  const item = CAUSES.find((candidate) => candidate.value === cause);
  return item ? item.key : 'causeOther';
}

export function StatusFilter({
  value,
  onChange,
}: {
  value: ReviewStatus | 'all';
  onChange: (status: ReviewStatus | 'all') => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-1 rounded-lg border border-[var(--color-border)] p-0.5">
      {STATUS_FILTERS.map((status) => (
        <UiButton
          key={status.value}
          type="button"
          onClick={() => onChange(status.value)}
          className={`px-2 py-1 rounded-md text-xs cursor-pointer border-none transition-colors duration-150 ${
            value === status.value
              ? 'bg-[var(--color-surface-hover)] text-[var(--color-text-primary)]'
              : 'bg-transparent text-[var(--color-text-muted)] hover:text-[var(--color-text-secondary)]'
          }`}
          data-testid={`review-status-${status.value}`}
        >
          {t(`monitoring.review.${status.key}`)}
        </UiButton>
      ))}
    </div>
  );
}

export function CauseFilter({
  value,
  onChange,
}: {
  value: ReviewRootCause | '';
  onChange: (cause: ReviewRootCause | '') => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      className="mb-3 flex flex-wrap items-center gap-1.5"
      data-testid="review-cause-filter"
    >
      <span className="font-mono text-2xs text-[var(--color-text-muted)]">
        {t('monitoring.review.causeFilterLabel', {
          defaultValue: '根因筛选',
        })}
      </span>
      <UiButton
        type="button"
        onClick={() => onChange('')}
        className={`rounded-md border px-2 py-0.5 text-2xs ${
          value === ''
            ? 'border-[var(--color-accent)] text-[var(--color-accent)]'
            : 'border-[var(--color-border)] text-[var(--color-text-muted)]'
        }`}
      >
        {t('monitoring.review.filterAll')}
      </UiButton>
      {CAUSES.map((cause) => (
        <UiButton
          key={cause.value}
          type="button"
          onClick={() => onChange(cause.value)}
          className={`rounded-md border px-2 py-0.5 text-2xs ${
            value === cause.value
              ? 'border-[var(--color-accent)] text-[var(--color-accent)]'
              : 'border-[var(--color-border)] text-[var(--color-text-muted)]'
          }`}
        >
          {t(`monitoring.review.${cause.key}`)}
        </UiButton>
      ))}
    </div>
  );
}
