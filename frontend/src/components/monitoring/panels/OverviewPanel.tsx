import { useMemo } from 'react';
import type { TimeRangeQuery } from '../../../types/monitoring';
import dayjs from 'dayjs';
import EChart from '../../shared/EChartLazy';
import AlertsSummaryCard from '../AlertsSummaryCard';
import DataGate from '../DataGate';
import EmptyState from '../../shared/EmptyState';
import { formatCount, formatMs, formatPct } from '../formatters';
import HealthScoreCard from '../HealthScoreCard';
import MetricPanel from '../MetricPanel';
import {
  isIntradayQuery,
  useMonitoringSummaryQuery,
  useMonitoringTimeseriesQuery,
} from '../useMonitoringQueries';
import { SLO_TARGET_PCT, useOverviewDerived } from '../useOverviewDerived';
import { useTranslation } from 'react-i18next';
import UiButton from '@/ui/button';

interface Props {
  timeQuery: TimeRangeQuery;
  onWindowChange: (hours: number) => void;
}

/** 检索日志下钻契约：预设窗口带 hours；自定义范围不带区间参数。 */
function logsHref(timeQuery: TimeRangeQuery, emptyOnly = false): string {
  const base = timeQuery.since
    ? '/retrieval-logs'
    : `/retrieval-logs?hours=${timeQuery.window_hours}`;
  if (!emptyOnly) return base;
  return base.includes('?') ? `${base}&empty=1` : `${base}?empty=1`;
}

/** 空窗口：告诉用户最近数据在哪里，并给出一键切换。 */
function OverviewNoData({
  latestDataAt,
  onWindowChange,
}: {
  latestDataAt: string | null;
  onWindowChange: (hours: number) => void;
}) {
  const { t } = useTranslation();
  return (
    <div data-testid="retrieval-section">
      <EmptyState
        icon={<span className="text-2xl">◌</span>}
        title={t('monitoring.noDataTitle', {
          defaultValue: '当前时间范围暂无监控数据',
        })}
        description={
          latestDataAt
            ? t('monitoring.noDataLatest', {
                defaultValue: `最近一次数据在 ${dayjs(
                  latestDataAt,
                ).format('MM-DD HH:mm')}，可切换到更长的窗口查看。`,
              })
            : t('monitoring.noDataDesc', {
                defaultValue: '调整时间范围，或等待检索流量产生后再查看趋势。',
              })
        }
        action={
          latestDataAt ? (
            <div
              className="flex items-center gap-2"
              data-testid="latest-data-hint"
            >
              <UiButton
                type="button"
                className="rounded-lg bg-[var(--color-accent)] px-3 py-1.5 text-xs text-[var(--color-text-on-accent)]"
                onClick={() => onWindowChange(24 * 30)}
              >
                {t('monitoring.viewRecent30d', {
                  defaultValue: '查看近 30 天',
                })}
              </UiButton>
              <UiButton
                type="button"
                className="rounded-lg border border-[var(--color-border)] bg-transparent px-3 py-1.5 text-xs text-[var(--color-text-secondary)]"
                onClick={() => onWindowChange(0)}
              >
                {t('monitoring.viewAllTime', {
                  defaultValue: '查看全部时间',
                })}
              </UiButton>
            </div>
          ) : undefined
        }
        centered
      />
    </div>
  );
}

/**
 * 总览 Tab：回答"系统健不健康"——健康分 + 四张核心趋势
 * （检索量 / 空召回 / 好评率 / 延迟分位带）+ 告警规则摘要。
 * 数据获取在本组件，图形编码在 useOverviewDerived。
 */
export default function OverviewPanel({ timeQuery, onWindowChange }: Props) {
  const { t } = useTranslation();
  const intraday = isIntradayQuery(timeQuery);

  const { data, isLoading, isError, refetch } =
    useMonitoringSummaryQuery(timeQuery);
  const {
    data: ts,
    isLoading: tsLoading,
    isError: tsError,
    refetch: tsRefetch,
  } = useMonitoringTimeseriesQuery(timeQuery);

  const points = useMemo(() => ts?.points ?? [], [ts]);
  const prevPoints = ts?.previous_points ?? null;

  const {
    volumeChartOption,
    goodRateChartOption,
    emptyRecallChartOption,
    latencyChartOption,
    totalDelta,
    emptyRecallDelta,
    goodRateDelta,
    latDelta,
    sloPct,
  } = useOverviewDerived({
    points,
    prevPoints,
    intraday,
    thresholds: data?.thresholds ?? null,
  });

  const retryAll = () => {
    void refetch();
    void tsRefetch();
  };
  const ready = data != null && ts != null;

  // 预设窗口后端返回对齐上期 → 环比位恒在（徽章或无基线占位）；
  // 自定义范围无对比概念 → 环比位整体隐藏。
  const comparisonAvailable = prevPoints != null;

  return (
    <DataGate
      loading={isLoading || tsLoading}
      error={isError || tsError}
      ready={ready}
      onRetry={retryAll}
    >
      {data && ts ? (
        <div className="flex flex-col gap-3">
          <AlertsSummaryCard alerts={data.alerts} />
          {data.retrieval.total === 0 ? (
            <OverviewNoData
              latestDataAt={data.latest_data_at}
              onWindowChange={onWindowChange}
            />
          ) : (
          <div
            className="grid grid-cols-1 gap-3 lg:grid-cols-[280px_minmax(0,1fr)_minmax(0,1fr)]"
            data-testid="retrieval-section"
          >
            <div className="lg:row-span-2">
              <HealthScoreCard
                health={data.health_score}
                thresholds={data.thresholds}
                scope={timeQuery.scope}
              />
            </div>

            <MetricPanel
              title={t('monitoring.chartVolumeTitle')}
              value={
                data.retrieval.total > 0
                  ? formatCount(data.retrieval.total)
                  : '—'
              }
              delta={totalDelta}
              deltaGoodWhenUp={true}
              comparisonAvailable={comparisonAvailable}
              href={logsHref(timeQuery)}
              testId="chart-volume"
            >
              <EChart
                option={volumeChartOption}
                height={200}
                ariaLabel={t('monitoring.chartVolumeTitle')}
                testId="chart-volume-canvas"
              />
            </MetricPanel>

            <MetricPanel
              title={t('monitoring.chartEmptyRecallTitle')}
              value={formatPct(
                data.retrieval.total > 0
                  ? data.retrieval.empty_recall_rate
                  : null,
              )}
              delta={emptyRecallDelta}
              deltaGoodWhenUp={false}
              comparisonAvailable={comparisonAvailable}
              href={logsHref(timeQuery, true)}
              testId="chart-emptyrecall-panel"
            >
              <EChart
                option={emptyRecallChartOption}
                height={200}
                ariaLabel={t('monitoring.chartEmptyRecallTitle')}
                testId="chart-emptyrecall"
              />
            </MetricPanel>

            <MetricPanel
              title={t('monitoring.chartGoodRateTitle')}
              value={formatPct(data.feedback.good_ratio)}
              delta={goodRateDelta}
              deltaGoodWhenUp={true}
              comparisonAvailable={comparisonAvailable}
              testId="chart-goodrate-panel"
            >
              <EChart
                option={goodRateChartOption}
                height={200}
                ariaLabel={t('monitoring.chartGoodRateTitle')}
                testId="chart-goodrate"
              />
            </MetricPanel>

            <MetricPanel
              title={t('monitoring.chartLatencyTitle')}
              value={formatMs(data.retrieval.latency_p50_ms)}
              delta={latDelta}
              deltaGoodWhenUp={false}
              comparisonAvailable={comparisonAvailable}
              substat={`P95 ${formatMs(
                data.retrieval.latency_p95_ms,
              )} · ${t('monitoring.sloAttain')} ${sloPct ?? '—'}%`}
              substatDanger={sloPct != null && sloPct < SLO_TARGET_PCT}
              href={logsHref(timeQuery)}
              testId="chart-latency-panel"
            >
              <EChart
                option={latencyChartOption}
                height={200}
                ariaLabel={t('monitoring.chartLatencyTitle')}
                testId="chart-latency"
              />
            </MetricPanel>
          </div>
          )}
        </div>
      ) : null}
    </DataGate>
  );
}
