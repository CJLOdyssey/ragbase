import { Search } from '@/components/icons/modules';
import { useTranslation } from 'react-i18next';
import {
  FORMAT_OPTIONS,
  STATUS_OPTIONS,
  TIME_RANGES,
  type TimeRange,
} from './knowledgeItemUtils';
import UiInput from '@/ui/input';
import UiSelect from '@/ui/select';

export interface KbOption {
  id: string;
  name: string;
}

export interface KnowledgeItemsToolbarProps {
  search: string;
  onSearch: (v: string) => void;
  formats: string[];
  onFormatsChange: (v: string[]) => void;
  statuses: string[];
  onStatusesChange: (v: string[]) => void;
  kbFilter: string;
  onKbFilterChange: (v: string) => void;
  kbs: KbOption[];
  timeRange: TimeRange;
  onTimeRangeChange: (v: TimeRange) => void;
  customFrom: string;
  customTo: string;
  onCustomTimeChange: (from: string, to: string) => void;
  /** 知识库详情页已锁定归属，隐藏知识库下拉。 */
  hideKbFilter?: boolean;
}

export default function KnowledgeItemsToolbar({
  search,
  onSearch,
  formats,
  onFormatsChange,
  statuses,
  onStatusesChange,
  kbFilter,
  onKbFilterChange,
  kbs,
  timeRange,
  onTimeRangeChange,
  customFrom,
  customTo,
  onCustomTimeChange,
  hideKbFilter = false,
}: KnowledgeItemsToolbarProps) {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-3">
      {/* 搜索行：仅搜索框（居中） */}
      <div className="flex items-center justify-center gap-2">
        <div className="relative w-full max-w-[360px]">
          <Search
            size={14}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--color-text-tertiary)] pointer-events-none"
          />
          <UiInput
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder={t('knowledgeItems.toolbar.searchPlaceholder', {
              defaultValue: '请输入文件名',
            })}
            aria-label={t('knowledgeItems.toolbar.searchPlaceholder', {
              defaultValue: '请输入文件名',
            })}
            className="w-full h-10 pl-8 pr-3 rounded-[9px] border border-[var(--color-border)] bg-[var(--color-surface-raised)] text-base outline-none focus:border-[var(--color-accent)] sm:h-9 sm:text-sm"
            data-testid="knowledgeItems-search"
          />
        </div>
      </div>

      {/* 筛选行：四下拉并列（居中），移动端垂直排列 */}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-center sm:gap-3">
        {!hideKbFilter && (
          <div className="grid grid-cols-[56px_minmax(0,1fr)] items-center gap-2 sm:flex sm:items-center sm:gap-1.5">
            <span className="whitespace-nowrap text-[11px] font-mono tracking-[0.06em] uppercase text-[var(--color-text-tertiary)]">
              {t('knowledgeItems.filter.kb', { defaultValue: '知识库' })}
            </span>
            <UiSelect
              value={kbFilter}
              onChange={(e) => onKbFilterChange(e.target.value)}
              className="h-10 w-full min-w-0 rounded-[8px] border border-[var(--color-border)] bg-[var(--color-surface-raised)] px-2 text-base text-[var(--color-text-secondary)] outline-none focus:border-[var(--color-accent)] sm:h-8 sm:w-[130px] sm:text-sm"
              data-testid="filter-kb"
            >
              <option value="all">
                {t('common.all', { defaultValue: '全部' })}
              </option>
              <option value="unassigned">
                {t('knowledgeItems.filter.unassigned', { defaultValue: '未分配' })}
              </option>
              {kbs.map((kb) => (
                <option key={kb.id} value={kb.id}>
                  {kb.name}
                </option>
              ))}
            </UiSelect>
          </div>
        )}

        <div className="grid grid-cols-[56px_minmax(0,1fr)] items-center gap-2 sm:flex sm:items-center sm:gap-1.5">
          <span className="whitespace-nowrap text-[11px] font-mono tracking-[0.06em] uppercase text-[var(--color-text-tertiary)]">
            {t('knowledgeItems.filter.format', { defaultValue: '格式' })}
          </span>
          <UiSelect
            value={formats.length === 0 ? 'all' : formats[0]}
            onChange={(e) => {
              const v = e.target.value;
              if (v === 'all') onFormatsChange([]);
              else onFormatsChange([v]);
            }}
            className="h-10 w-full min-w-0 rounded-[8px] border border-[var(--color-border)] bg-[var(--color-surface-raised)] px-2 text-base text-[var(--color-text-secondary)] outline-none focus:border-[var(--color-accent)] sm:h-8 sm:w-[110px] sm:text-sm"
            data-testid="filter-format"
          >
            <option value="all">
              {t('common.all', { defaultValue: '全部' })}
            </option>
            {FORMAT_OPTIONS.map((fmt) => (
              <option key={fmt} value={fmt}>
                {fmt.toUpperCase()}
              </option>
            ))}
          </UiSelect>
        </div>

        <div className="grid grid-cols-[56px_minmax(0,1fr)] items-center gap-2 sm:flex sm:items-center sm:gap-1.5">
          <span className="whitespace-nowrap text-[11px] font-mono tracking-[0.06em] uppercase text-[var(--color-text-tertiary)]">
            {t('knowledgeItems.filter.status', { defaultValue: '索引状态' })}
          </span>
          <UiSelect
            value={statuses.length === 0 ? 'all' : statuses[0]}
            onChange={(e) => {
              const v = e.target.value;
              if (v === 'all') onStatusesChange([]);
              else onStatusesChange([v]);
            }}
            className="h-10 w-full min-w-0 rounded-[8px] border border-[var(--color-border)] bg-[var(--color-surface-raised)] px-2 text-base text-[var(--color-text-secondary)] outline-none focus:border-[var(--color-accent)] sm:h-8 sm:w-[110px] sm:text-sm"
            data-testid="filter-status"
          >
            <option value="all">
              {t('common.all', { defaultValue: '全部' })}
            </option>
            {STATUS_OPTIONS.map((s) => {
              const label = t(`knowledgeItems.status.${s}`, { defaultValue: s });
              return (
                <option key={s} value={s}>
                  {label}
                </option>
              );
            })}
          </UiSelect>
        </div>

        <div className="grid grid-cols-[56px_minmax(0,1fr)] items-center gap-2 sm:flex sm:items-center sm:gap-1.5">
          <span className="whitespace-nowrap text-[11px] font-mono tracking-[0.06em] uppercase text-[var(--color-text-tertiary)]">
            {t('knowledgeItems.filter.time', { defaultValue: '更新时间' })}
          </span>
          <UiSelect
            value={timeRange}
            onChange={(e) => onTimeRangeChange(e.target.value as TimeRange)}
            className="h-10 w-full min-w-0 rounded-[8px] border border-[var(--color-border)] bg-[var(--color-surface-raised)] px-2 text-base text-[var(--color-text-secondary)] outline-none focus:border-[var(--color-accent)] sm:h-8 sm:w-[110px] sm:text-sm"
            data-testid="filter-time"
          >
            {TIME_RANGES.map((r) => (
              <option key={r.value} value={r.value}>
                {t(r.labelKey, { defaultValue: r.defaultLabel })}
              </option>
            ))}
          </UiSelect>
          {timeRange === 'custom' && (
            <span className="flex items-center gap-1 ml-1">
              <UiInput
                type="date"
                value={customFrom}
                onChange={(e) => onCustomTimeChange(e.target.value, customTo)}
                className="h-10 rounded-[8px] border border-[var(--color-border)] bg-[var(--color-surface-raised)] px-2 text-base sm:h-8 sm:text-xs"
                data-testid="filter-time-from"
              />
              <span className="text-[var(--color-text-tertiary)]">~</span>
              <UiInput
                type="date"
                value={customTo}
                onChange={(e) => onCustomTimeChange(customFrom, e.target.value)}
                className="h-10 rounded-[8px] border border-[var(--color-border)] bg-[var(--color-surface-raised)] px-2 text-base sm:h-8 sm:text-xs"
                data-testid="filter-time-to"
              />
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

