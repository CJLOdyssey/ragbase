import { useEffect, useRef, useState } from 'react';
import EmptyState from '../shared/EmptyState';
import LoadingState from '../shared/LoadingState';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Checkbox, DatePicker, InputNumber, Tag } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { FileSearch } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import {
  getRetrievalStats,
  listRetrievalLogs,
} from '../../api/client/retrievalLogs';
import LatencyBar from './LatencyBar';
import LogsPagination from './LogsPagination';
import RetrievalStatsCharts from './RetrievalStatsCharts';
import RetrievalTable from './RetrievalTable';

const HOUR_OPTIONS = [
  { hours: 0, key: 'monitoring.windowAll' },
  { hours: 24, key: 'monitoring.windowDay' },
  { hours: 72, key: 'retrievalLogs.last72h' },
  { hours: 168, key: 'monitoring.windowWeek' },
] as const;

/**
 * 双层时间控件（对齐质量监控页惯例）：预设窗口按钮组 + 自定义绝对范围。
 * 自定义范围优先于预设窗口；URL 为唯一事实源，刷新/分享可还原。
 */
function TimeControls({
  sinceHours,
  range,
}: {
  sinceHours: number;
  range: [Dayjs, Dayjs] | null;
}) {
  const { t } = useTranslation();
  const [, setSearchParams] = useSearchParams();

  const writeParams = (mutate: (next: URLSearchParams) => void) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        mutate(next);
        return next;
      },
      { replace: true },
    );
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <DatePicker.RangePicker
        popupClassName="mobile-picker"
        showTime={{ format: 'HH:mm' }}
        format="YYYY-MM-DD HH:mm"
        value={range}
        allowClear
        disabledDate={(d) => d.isAfter(dayjs(), 'day')}
        onChange={(v) =>
          writeParams((next) => {
            if (v && v[0] && v[1]) {
              next.set('since', v[0].toISOString());
              next.set('until', v[1].toISOString());
              next.delete('hours');
            } else {
              next.delete('since');
              next.delete('until');
            }
          })
        }
        placeholder={[t('monitoring.rangeStart'), t('monitoring.rangeEnd')]}
        data-testid="logs-custom-range"
      />
      <div className="hidden md:block flex-1" />
      <div className="flex items-center gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-raised)] p-1 shrink-0">
        {HOUR_OPTIONS.map((w) => (
          <button
            key={w.hours}
            className={`px-2 py-1.5 rounded-md text-xs cursor-pointer border-none transition-colors duration-150 sm:px-3 sm:text-sm ${
              !range && sinceHours === w.hours
                ? 'bg-[var(--color-accent)] text-[var(--color-text-on-accent)]'
                : 'bg-transparent text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
            }`}
            onClick={() =>
              writeParams((next) => {
                next.delete('since');
                next.delete('until');
                if (w.hours > 0) next.set('hours', String(w.hours));
                else next.delete('hours');
              })
            }
            data-testid={`window-${w.hours}`}
          >
            {t(w.key)}
          </button>
        ))}
      </div>
    </div>
  );
}

/** 筛选工具栏 —— 全部条件自持 URL 同步；页码重置由父组件的参数派生逻辑处理。 */
function LogsToolbar({
  emptyOnly,
  maxLatency,
}: {
  emptyOnly: boolean;
  maxLatency: string;
}) {
  const { t } = useTranslation();
  const [, setSearchParams] = useSearchParams();

  const writeParams = (mutate: (next: URLSearchParams) => void) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        mutate(next);
        return next;
      },
      { replace: true },
    );
  };

  // 输入框绑定本地草稿态：URL 逐键写入不再打断 rc-input-number 的内部缓冲
  // （直接受控于 URL 时首键重渲染会吞掉后续按键，500 只剩 5）。
  // lastSynced 去重自身写入，仅外部变更（返回/分享链接）才回填草稿。
  const [latencyDraft, setLatencyDraft] = useState(maxLatency);
  const lastSyncedRef = useRef(maxLatency);

  useEffect(() => {
    if (maxLatency !== lastSyncedRef.current) {
      lastSyncedRef.current = maxLatency;
      setLatencyDraft(maxLatency);
    }
  }, [maxLatency]);

  const handleLatencyChange = (v: number | null) => {
    const next = v == null ? '' : String(v);
    lastSyncedRef.current = next;
    setLatencyDraft(next);
    writeParams((p) => {
      if (next) p.set('max_latency', next);
      else p.delete('max_latency');
    });
  };

  return (
    <div className="flex flex-col gap-2 mb-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-raised)] px-4 py-2.5 sm:flex-row sm:items-center sm:gap-4">
    <div className="flex items-center justify-between gap-2">
        <Checkbox
          checked={emptyOnly}
          onChange={(e) => {
            writeParams((next) => {
              if (e.target.checked) next.set('empty', '1');
              else next.delete('empty');
            });
          }}
        >
          {t('retrievalLogs.emptyOnly')}
        </Checkbox>
        <div className="w-px h-4 bg-[var(--color-border)]" />
    <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-[var(--color-text-secondary)]">
            {t('retrievalLogs.maxLatency')}
          </span>
          <InputNumber
            value={latencyDraft ? Number(latencyDraft) : null}
            placeholder="0"
            min={0}
            onChange={handleLatencyChange}
            className="w-24"
          />
          <span className="text-xs text-[var(--color-text-muted)] font-mono">
            ms
          </span>
        </div>
      </div>
      <div className="flex items-center gap-2 sm:ml-auto">
        {maxLatency && (
          <Tag color="blue" style={{ marginInlineEnd: 0 }}>
            {t('retrievalLogs.latencyFilterTag', { maxLatency })}
          </Tag>
        )}
      </div>
    </div>
  );
}

/** URL 参数 → 时间窗口解析（自定义绝对范围优先于 hours 预设）。 */
function resolveTimeWindow(searchParams: URLSearchParams): {
  range: [Dayjs, Dayjs] | null;
  sinceHours: number;
  apiWindow: { since: string; until: string } | { since_hours?: number };
  timeKey: string;
} {
  const sinceParam = searchParams.get('since');
  const untilParam = searchParams.get('until');
  // URL 可被手动编辑/分享篡改：非法时间参数视为无自定义范围，
  // 否则 dayjs(Invalid).toISOString() 抛 RangeError 整页崩溃。
  let range: [Dayjs, Dayjs] | null = null;
  if (sinceParam && untilParam) {
    const since = dayjs(sinceParam);
    const until = dayjs(untilParam);
    if (since.isValid() && until.isValid()) {
      range = [since, until];
    }
  }
  const sinceHours = Number(searchParams.get('hours')) || 0;
  const apiWindow = range
    ? { since: range[0].toISOString(), until: range[1].toISOString() }
    : { since_hours: sinceHours || undefined };
  const timeKey = range
    ? `range-${sinceParam}-${untilParam}`
    : `hours-${sinceHours}`;
  return { range, sinceHours, apiWindow, timeKey };
}

/** 趋势图标题用窗口标签：自定义区间显示起止，预设窗口显示文案。 */
function resolveRangeLabel(
  t: (key: string) => string,
  range: [Dayjs, Dayjs] | null,
  sinceHours: number,
): string {
  if (range) {
    return `${range[0].format('MM-DD HH:mm')} ~ ${range[1].format('MM-DD HH:mm')}`;
  }
  return t(
    HOUR_OPTIONS.find((w) => w.hours === sinceHours)?.key ??
      'monitoring.windowAll',
  );
}

function RetrievalLogResults({
  isLoading,
  isError,
  items,
  stats,
  rangeLabel,
  expandedId,
  onToggle,
}: {
  isLoading: boolean;
  isError: boolean;
  items: Awaited<ReturnType<typeof listRetrievalLogs>>['items'];
  stats: Awaited<ReturnType<typeof getRetrievalStats>> | undefined;
  rangeLabel: string;
  expandedId: string | null;
  onToggle: (id: string) => void;
}) {
  const { t } = useTranslation();
  if (isLoading) return <LoadingState centered />;
  if (isError) {
    // 查询失败（网络/500）与「无日志」区分：空态误导用户以为没问题。
    return (
      <EmptyState
        icon={<FileSearch size={24} />}
        title={t('retrievalLogs.loadFailed')}
        description={t('retrievalLogs.loadFailedDesc')}
        centered
      />
    );
  }
  if (items.length === 0) {
    return (
      <EmptyState
        icon={<FileSearch size={24} />}
        title={t('retrievalLogs.noLogs')}
        description={t('retrievalLogs.noLogsDesc')}
        centered
      />
    );
  }
  return (
    <>
      {stats && <RetrievalStatsCharts stats={stats} rangeLabel={rangeLabel} />}
      <LatencyBar items={items} />
      <RetrievalTable items={items} expandedId={expandedId} onToggle={onToggle} />
    </>
  );
}

export default function RetrievalLogPage() {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  // 下钻契约：监控页 KPI 卡通过 ?hours=&empty= 携带过滤条件直达；
  // 自定义范围 ?since=&until=（ISO）优先；URL 为唯一事实源。
  const { range, sinceHours, apiWindow, timeKey } =
    resolveTimeWindow(searchParams);
  const emptyOnly = searchParams.get('empty') === '1';
  const maxLatency = searchParams.get('max_latency') ?? '';
  const paramsKey = `${timeKey}|${emptyOnly}|${maxLatency}`;

  const [pagination, setPagination] = useState(() => ({
    paramsKey,
    page: 1,
    cursor: null as string | null,
    // 已翻过的游标栈：上一页回到栈顶，不再用 offset 重算。
    cursorStack: [null] as Array<string | null>,
  }));
  const { page, cursor } = pagination;
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const pageSize = 20;

  // 筛选变化时由 URL 派生并重置分页，避免在 render 中读写 ref。
  if (pagination.paramsKey !== paramsKey) {
    setPagination({ paramsKey, page: 1, cursor: null, cursorStack: [null] });
  }

  // placeholderData：换筛选时保留旧内容渲染，工具栏不卸载、输入焦点不丢。
  const { data, isLoading, isError } = useQuery({
    queryKey: ['retrieval-logs', page, cursor, emptyOnly, maxLatency, timeKey],
    queryFn: () =>
      listRetrievalLogs({
        page,
        page_size: pageSize,
        cursor: cursor ?? undefined,
        empty_only: emptyOnly || undefined,
        max_latency_ms: maxLatency ? Number(maxLatency) : undefined,
        ...apiWindow,
      }),
    placeholderData: keepPreviousData,
  });

  const { data: stats } = useQuery({
    queryKey: ['retrieval-stats', emptyOnly, maxLatency, timeKey],
    queryFn: () =>
      getRetrievalStats({
        empty_only: emptyOnly || undefined,
        max_latency_ms: maxLatency ? Number(maxLatency) : undefined,
        ...apiWindow,
      }),
    placeholderData: keepPreviousData,
  });

  const total = data?.total ?? 0;
  const nextCursor = data?.nextCursor ?? null;
  // 有游标时至少还有一页；旧响应没有游标则按总数估算
  const totalPages = data
    ? Math.max(Math.ceil(total / pageSize), nextCursor ? page + 1 : page)
    : 0;
  const items = data?.items ?? [];

  // 下一页压栈，上一页弹栈：回退不重算 offset
  const handlePageChange = (next: number) => {
    setPagination((prev) => {
      if (next > prev.page) {
        return {
          ...prev,
          page: next,
          cursor: nextCursor,
          cursorStack: [...prev.cursorStack, nextCursor],
        };
      }
      const cursorStack = prev.cursorStack.slice(0, -1);
      return {
        ...prev,
        page: next,
        cursorStack,
        cursor: cursorStack[cursorStack.length - 1] ?? null,
      };
    });
  };
  const rangeLabel = resolveRangeLabel(t, range, sinceHours);

  const toggleRow = (id: string) =>
    setExpandedId((cur) => (cur === id ? null : id));

  return (
    <div className="flex flex-col h-full bg-[var(--color-surface)]">
      <div className="flex flex-col gap-2 px-4 py-4 border-b border-[var(--color-border)] sm:px-6 lg:px-8">
        <h1 className="text-lg font-semibold text-[var(--color-text-primary)] m-0">
          {t('retrievalLogs.title')}
        </h1>
        <TimeControls sinceHours={sinceHours} range={range} />
      </div>

      <div className="flex-1 overflow-y-auto min-h-0 px-4 py-6 sm:px-6 lg:px-8">
        {!isLoading && (
          <LogsToolbar emptyOnly={emptyOnly} maxLatency={maxLatency} />
        )}
        <RetrievalLogResults
          isLoading={isLoading}
          isError={isError}
          items={items}
          stats={stats}
          rangeLabel={rangeLabel}
          expandedId={expandedId}
          onToggle={toggleRow}
        />
        {!isLoading && (
          <LogsPagination
            page={page}
            totalPages={totalPages}
            total={total}
            onPageChange={handlePageChange}
          />
        )}
      </div>
    </div>
  );
}
