import { useTranslation } from 'react-i18next';

interface LoadingStateProps {
  message?: string;
  centered?: boolean;
  rows?: number;
}

/**
 * 页面/区块加载态：默认为骨架屏，文字只保留给屏幕阅读器。
 * 这样列表、表格、卡片区域不再以“加载中…”纯文字作为主要反馈。
 */
export default function LoadingState({
  message,
  centered = false,
  rows = 3,
}: LoadingStateProps) {
  const { t } = useTranslation();
  const label = message ?? t('common.loading');

  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex w-full items-center justify-center ${centered ? 'h-full' : 'py-8'}`}
    >
      <div className="w-full max-w-xl space-y-3 px-4" aria-hidden>
        {Array.from({ length: rows }).map((_, index) => (
          <div
            key={index}
            className="flex animate-pulse items-center gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-raised)] px-4 py-3"
          >
            <div className="h-8 w-8 shrink-0 rounded-md bg-[var(--color-surface-hover)]" />
            <div className="flex-1 space-y-2">
              <div
                className="h-3 rounded bg-[var(--color-surface-hover)]"
                style={{ width: `${72 - (index % 3) * 12}%` }}
              />
              <div
                className="h-2.5 rounded bg-[var(--color-surface-hover)]"
                style={{ width: `${44 + (index % 3) * 8}%` }}
              />
            </div>
          </div>
        ))}
      </div>
      <span className="sr-only">{label}</span>
    </div>
  );
}
