import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import EmptyState from '../shared/EmptyState';
import LoadingState from '../shared/LoadingState';
import PageHeader from '../shared/PageHeader';
import PageShell from '../shared/PageShell';
import SidebarToggle from '../studio/SidebarToggle';
import { Download, FileSearch, Search } from '@/components/icons/modules';
import {
  exportRetrievalLogs,
  getRetrievalStats,
  listRetrievalLogs,
  type RetrievalScope,
} from '@/data/retrieval_logs';
import UiButton from '@/ui/button';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { DatePicker, InputNumber } from 'antd';
import Checkbox from '@/ui/checkbox';
import { AppInput } from '@/components/common/app_input';
import { AppTag } from '@/components/common/app_tag';
import dayjs, { type Dayjs } from 'dayjs';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import LatencyBar from './LatencyBar';
import LogsPagination from './LogsPagination';
import RetrievalStatsCharts from './RetrievalStatsCharts';
import RetrievalTable from './RetrievalTable';

type ApiWindow = { since: string; until: string } | { since_hours?: number };

const HOUR_OPTIONS = [
  { hours: 0, key: 'monitoring.windowAll' },
  { hours: 24, key: 'monitoring.windowDay' },
  { hours: 72, key: 'retrievalLogs.last72h' },
  { hours: 168, key: 'monitoring.windowWeek' },
] as const;

/** 写 URL 的公共封装：URL 是筛选状态唯一事实源。 */
function useUrlWriter() {
  const [, setSearchParams] = useSearchParams();
  return (mutate: (next: URLSearchParams) => void) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        mutate(next);
        return next;
      },
      { replace: true },
    );
  };
}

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
  const writeParams = useUrlWriter();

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
          <UiButton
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
          </UiButton>
        ))}
      </div>
    </div>
  );
}

/** 数据范围切换：仅审计角色可见；默认全站，可切回“仅我”。 */
function ScopeSwitch({ scope }: { scope: RetrievalScope }) {
  const { t } = useTranslation();
  const writeParams = useUrlWriter();
  const options: Array<{ value: RetrievalScope; key: string }> = [
    { value: 'all', key: 'retrievalLogs.scopeAll' },
    { value: 'mine', key: 'retrievalLogs.scopeMine' },
  ];
  return (
    <div className="flex items-center gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-raised)] p-1 shrink-0">
      {options.map((option) => (
        <UiButton
          key={option.value}
          className={`px-2.5 py-1.5 rounded-md text-xs cursor-pointer border-none transition-colors duration-150 ${
            scope === option.value
              ? 'bg-[var(--color-accent)] text-[var(--color-text-on-accent)]'
              : 'bg-transparent text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
          }`}
          onClick={() =>
            writeParams((next) => {
              if (option.value === 'mine') next.set('scope', 'mine');
              else next.delete('scope');
            })
          }
          data-testid={`scope-${option.value}`}
        >
          {t(option.key)}
        </UiButton>
      ))}
    </div>
  );
}

/** 关键词搜索：本地草稿 + 350ms 防抖，避免逐键重置分页。 */
function QuerySearch({ q }: { q: string }) {
  const { t } = useTranslation();
  const writeParams = useUrlWriter();
  const [draft, setDraft] = useState(q);
  const lastSyncedRef = useRef(q);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (q !== lastSyncedRef.current) {
      lastSyncedRef.current = q;
      setDraft(q);
    }
  }, [q]);

  useEffect(
    () => () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const commit = (value: string) => {
    const next = value.trim();
    lastSyncedRef.current = next;
    writeParams((params) => {
      if (next) params.set('q', next);
      else params.delete('q');
    });
  };

  const handleChange = (value: string) => {
    setDraft(value);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => commit(value), 350);
  };

  const commitNow = () => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    commit(draft);
  };

  return (
    <AppInput
      allowClear
      value={draft}
      prefix={<Search size={14} className="text-[var(--color-text-muted)]" />}
      placeholder={t('retrievalLogs.searchPlaceholder')}
      onChange={(event) => handleChange(event.target.value)}
      onPressEnter={commitNow}
      className="w-full sm:w-64"
      data-testid="logs-keyword"
    />
  );
}

/** 筛选工具栏 —— 全部条件自持 URL 同步；页码重置由父组件的参数派生逻辑处理。 */
function LogsToolbar({
  emptyOnly,
  maxLatency,
  q,
  scope,
  apiWindow,
  total,
}: {
  emptyOnly: boolean;
  maxLatency: string;
  q: string;
  scope: RetrievalScope;
  apiWindow: ApiWindow;
  total: number;
}) {
  const { t } = useTranslation();
  const writeParams = useUrlWriter();
  const [exportState, setExportState] = useState<'idle' | 'loading' | 'error'>(
    'idle',
  );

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

  const handleExport = async () => {
    setExportState('loading');
    try {
      await exportRetrievalLogs({
        empty_only: emptyOnly || undefined,
        max_latency_ms: maxLatency ? Number(maxLatency) : undefined,
        q: q || undefined,
        scope,
        ...apiWindow,
      });
      setExportState('idle');
    } catch {
      setExportState('error');
    }
  };

  return (
    <div className="mb-4 border-b border-[var(--color-border-subtle)] pb-3">
      <div className="flex flex-wrap items-center gap-3">
        <QuerySearch q={q} />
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
        <div className="hidden sm:block w-px h-4 bg-[var(--color-border)]" />
        <div className="flex items-center gap-2">
          <span className="text-sm text-[var(--color-text-secondary)]">
            {t('retrievalLogs.maxLatency')}
          </span>
          <InputNumber
            value={latencyDraft === '' ? null : Number(latencyDraft)}
            placeholder="0"
            min={0}
            onChange={handleLatencyChange}
            className="w-24"
          />
          <span className="text-xs text-[var(--color-text-muted)] font-mono">
            ms
          </span>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {maxLatency && (
            <AppTag tone="info" style={{ marginInlineEnd: 0 }}>
              {t('retrievalLogs.latencyFilterTag', { maxLatency })}
            </AppTag>
          )}
          {exportState === 'error' && (
            <span className="text-xs" style={{ color: 'var(--color-danger)' }}>
              {t('retrievalLogs.exportFailed')}
            </span>
          )}
          <UiButton
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs cursor-pointer border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] disabled:opacity-40 disabled:cursor-not-allowed"
            onClick={handleExport}
            disabled={total === 0 || exportState === 'loading'}
            data-testid="logs-export"
          >
            <Download size={14} />
            {exportState === 'loading'
              ? t('retrievalLogs.exporting')
              : t('retrievalLogs.export')}
          </UiButton>
        </div>
      </div>
    </div>
  );
}

/** URL 参数 → 时间窗口解析（自定义绝对范围优先于 hours 预设）。 */
function resolveTimeWindow(searchParams: URLSearchParams): {
  range: [Dayjs, Dayjs] | null;
  sinceHours: number;
  apiWindow: ApiWindow;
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
  // 预设窗口只接受 0–720 小时（与后端校验一致），避免手工改 URL 触发 422。
  const rawHours = Number(searchParams.get('hours'));
  const sinceHours = Number.isFinite(rawHours)
    ? Math.min(720, Math.max(0, Math.floor(rawHours)))
    : 0;
  const apiWindow: ApiWindow = range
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

/** URL + 登录角色 → 页面筛选状态（带默认“审计角色看全站”的语义）。 */
function useLogViewState(searchParams: URLSearchParams) {
  const { user } = useAuth();
  const { range, sinceHours, apiWindow, timeKey } =
    resolveTimeWindow(searchParams);
  const emptyOnly = searchParams.get('empty') === '1';
  // 非法/超长的 URL 参数直接忽略，避免分享链接被手工篡改后整页 422。
  const rawMaxLatency = searchParams.get('max_latency') ?? '';
  const maxLatency = /^\d{1,9}$/.test(rawMaxLatency) ? rawMaxLatency : '';
  const q = (searchParams.get('q') ?? '').slice(0, 200);
  const roles = user?.roles ?? [];
  const canViewAll = roles.includes('admin') || roles.includes('auditor');
  const scope: RetrievalScope =
    canViewAll && searchParams.get('scope') !== 'mine' ? 'all' : 'mine';
  const filtersActive = emptyOnly || Boolean(maxLatency) || Boolean(q);
  const paramsKey = `${timeKey}|${emptyOnly}|${maxLatency}|${q}|${scope}`;
  return {
    range,
    sinceHours,
    apiWindow,
    timeKey,
    emptyOnly,
    maxLatency,
    q,
    canViewAll,
    scope,
    filtersActive,
    paramsKey,
  };
}

/** 无数据时按 0 页展示；有 nextCursor 时至少多一页（旧响应无游标则按总数估算）。 */
function resolveTotalPages(
  total: number,
  page: number,
  pageSize: number,
  nextCursor: string | null,
): number {
  return Math.max(Math.ceil(total / pageSize), nextCursor ? page + 1 : page);
}

/** 下一页压栈、上一页弹栈；返回新的分页状态（不读写 ref）。 */
function stepPagination(
  prev: {
    paramsKey: string;
    page: number;
    cursor: string | null;
    cursorStack: Array<string | null>;
  },
  next: number,
  nextCursor: string | null,
) {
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
}

function RetrievalLogResults({
  isLoading,
  isError,
  items,
  stats,
  rangeLabel,
  expandedId,
  onToggle,
  scope,
  filtersActive,
}: {
  isLoading: boolean;
  isError: boolean;
  items: Awaited<ReturnType<typeof listRetrievalLogs>>['items'];
  stats: Awaited<ReturnType<typeof getRetrievalStats>> | undefined;
  rangeLabel: string;
  expandedId: string | null;
  onToggle: (id: string) => void;
  scope: RetrievalScope;
  filtersActive: boolean;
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
      <>
        {/* 列表为空但窗口内仍有检索时，保留构成类图表：否则筛选一收紧图表就消失，
            反而看不出“空召回比例/延迟分布是否正常”。 */}
        {stats && stats.hitRate.total > 0 && (
          <RetrievalStatsCharts
            stats={stats}
            rangeLabel={rangeLabel}
            filtersActive={filtersActive}
          />
        )}
        <EmptyState
          icon={<FileSearch size={24} />}
          title={t('retrievalLogs.noLogs')}
          description={t('retrievalLogs.noLogsDesc')}
          centered
        />
      </>
    );
  }
  return (
    <>
      {stats && (
        <RetrievalStatsCharts
          stats={stats}
          rangeLabel={rangeLabel}
          filtersActive={filtersActive}
        />
      )}
      <div className="mt-4">
        <LatencyBar
          items={items}
          percentiles={stats?.latencyPercentiles ?? null}
        />
      </div>
      <RetrievalTable
        items={items}
        expandedId={expandedId}
        onToggle={onToggle}
        scope={scope}
      />
    </>
  );
}

export default function RetrievalLogPage() {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  // 下钻契约：监控页 KPI 卡通过 ?hours=&empty= 携带过滤条件直达；
  // 自定义范围 ?since=&until=（ISO）优先；URL 为唯一事实源。
  const {
    range,
    sinceHours,
    apiWindow,
    timeKey,
    emptyOnly,
    maxLatency,
    q,
    canViewAll,
    scope,
    filtersActive,
    paramsKey,
  } = useLogViewState(searchParams);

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
    queryKey: [
      'retrieval-logs',
      page,
      cursor,
      emptyOnly,
      maxLatency,
      q,
      scope,
      timeKey,
    ],
    queryFn: () =>
      listRetrievalLogs({
        page,
        page_size: pageSize,
        cursor: cursor ?? undefined,
        empty_only: emptyOnly || undefined,
        max_latency_ms: maxLatency ? Number(maxLatency) : undefined,
        q: q || undefined,
        scope,
        ...apiWindow,
      }),
    placeholderData: keepPreviousData,
  });

  const { data: stats } = useQuery({
    queryKey: ['retrieval-stats', emptyOnly, maxLatency, q, scope, timeKey],
    queryFn: () =>
      getRetrievalStats({
        empty_only: emptyOnly || undefined,
        max_latency_ms: maxLatency ? Number(maxLatency) : undefined,
        q: q || undefined,
        scope,
        ...apiWindow,
      }),
    placeholderData: keepPreviousData,
  });

  const total = data?.total ?? 0;
  const nextCursor = data?.nextCursor ?? null;
  const totalPages = data
    ? resolveTotalPages(total, page, pageSize, nextCursor)
    : 0;
  const items = data?.items ?? [];

  // 下一页压栈，上一页弹栈：回退不重算 offset
  const handlePageChange = (next: number) =>
    setPagination((prev) => stepPagination(prev, next, nextCursor));
  const rangeLabel = resolveRangeLabel(t, range, sinceHours);
  const toggleRow = (id: string) =>
    setExpandedId((cur) => (cur === id ? null : id));

  return (
    <div className="flex h-full flex-col">
      <PageShell>
        <PageHeader
          leading={<SidebarToggle />}
          title={t('retrievalLogs.title')}
          description={
            scope === 'all'
              ? t('retrievalLogs.scopeAllHint')
              : t('retrievalLogs.scopeMineHint')
          }
        >
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            {canViewAll && <ScopeSwitch scope={scope} />}
            <TimeControls sinceHours={sinceHours} range={range} />
          </div>
        </PageHeader>

        <div className="page-content page-scroll flex-1 overflow-y-auto min-h-0 px-4 py-6 sm:px-6 lg:px-10">
          {!isLoading && (
            <LogsToolbar
              emptyOnly={emptyOnly}
              maxLatency={maxLatency}
              q={q}
              scope={scope}
              apiWindow={apiWindow}
              total={total}
            />
          )}
          <RetrievalLogResults
            isLoading={isLoading}
            isError={isError}
            items={items}
            stats={stats}
            rangeLabel={rangeLabel}
            expandedId={expandedId}
            onToggle={toggleRow}
            scope={scope}
            filtersActive={filtersActive}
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
      </PageShell>
    </div>
  );
}
