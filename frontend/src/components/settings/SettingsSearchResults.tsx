import { useMemo } from 'react';
import UiButton from '@/ui/button';
import { useTranslation } from 'react-i18next';
import {
  SEARCH_ENTRIES,
  SETTINGS_TABS,
  type SearchEntry,
} from './settingsSchema';

interface Props {
  query: string;
  onSelect: (entry: SearchEntry) => void;
}

/**
 * 跨 Tab 的搜索结果列表：按 Tab 分组展示，点击命中项跳转到对应面板。
 * 从 SettingsModal 拆出来，既降低弹窗复杂度，也让搜索逻辑单独可测。
 */
export default function SettingsSearchResults({ query, onSelect }: Props) {
  const { t } = useTranslation();
  const normalized = query.trim().toLowerCase();

  const results = useMemo(() => {
    if (!normalized) return [];
    return SEARCH_ENTRIES.filter((entry) =>
      `${t(entry.labelKey)} ${t(entry.descKey)} ${entry.keywords?.join(' ') ?? ''}`
        .toLowerCase()
        .includes(normalized),
    );
  }, [normalized, t]);

  const grouped = useMemo(
    () =>
      SETTINGS_TABS.map((tab) => ({
        tab,
        items: results.filter((entry) => entry.tab === tab),
      })).filter((group) => group.items.length > 0),
    [results],
  );

  if (grouped.length === 0) {
    return (
      <p className="px-2 py-6 text-center text-sm text-[var(--color-text-muted)]">
        {t('common.noResults', { defaultValue: '没有匹配的设置项' })}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {grouped.map((group) => (
        <div key={group.tab} className="flex flex-col gap-1">
          <p className="px-2 text-[11px] font-medium uppercase tracking-wide text-[var(--color-text-muted)]">
            {t(`settings.${group.tab}`)}
          </p>
          {group.items.map((entry) => (
            <UiButton
              key={entry.id}
              type="button"
              onClick={() => onSelect(entry)}
              className="flex w-full items-center justify-between gap-3 rounded-[var(--radius-btn)] px-2 py-2 text-left transition-colors hover:bg-[var(--color-surface-hover)]"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-[var(--color-text-primary)]">
                  {t(entry.labelKey)}
                </span>
                <span className="mt-0.5 block text-xs text-[var(--color-text-muted)]">
                  {t(entry.descKey)}
                </span>
              </span>
              {entry.immediate ? (
                <span className="shrink-0 rounded bg-[color-mix(in_srgb,var(--color-accent)_12%,transparent)] px-1.5 py-0.5 text-[11px] text-[var(--color-accent-soft)]">
                  {t('settings.immediate', { defaultValue: '即时生效' })}
                </span>
              ) : null}
            </UiButton>
          ))}
        </div>
      ))}
    </div>
  );
}
