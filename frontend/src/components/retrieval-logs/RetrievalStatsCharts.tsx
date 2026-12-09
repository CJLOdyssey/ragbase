import { useMemo } from 'react';
import EChart, { type EChartsOption } from '../shared/EChartLazy';
import { STATUS_COLORS } from '../shared/statusColors';
import { Info } from '@/components/icons/modules';
import { useTranslation } from 'react-i18next';
import type { RetrievalStatsResponse } from '@/data/retrieval_logs';
import {
  axisLabelBase,
  axisLineBase,
  axisUnitName,
  HEAT_RAMP,
} from './chartAxis';
import { LATENCY_AMBER, LATENCY_GREEN, LATENCY_RED } from './latency';

interface Props {
  stats: RetrievalStatsResponse;
  /** 当前时间窗口标签（近24小时/近72小时/近7天/全部/自定义区间），用于趋势图标题。 */
  rangeLabel: string;
  /** 勾选“仅空召回 / 最大延迟 / 关键词”时，提示构成类指标仍按全窗口统计。 */
  filtersActive: boolean;
}

function LatencyBarChart({ stats }: { stats: RetrievalStatsResponse }) {
  const { t } = useTranslation();
  const option: EChartsOption = useMemo(() => {
    const buckets = stats.latencyDistribution;
    // 分档由后端按监控同一组边界返回（<0.5s…≥8s），颜色按“快/预警/越界”三段映射。
    const colorFor = (index: number) => {
      if (index <= 2) return LATENCY_GREEN;
      if (index <= 4) return LATENCY_AMBER;
      return LATENCY_RED;
    };
    const labels = buckets.map((b) => b.range);
    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params: unknown) => {
          const list = params as Array<{ dataIndex: number }>;
          const bucket = buckets[list[0].dataIndex];
          return `${bucket.range}：<b>${bucket.count}</b>（${bucket.percentage}%）`;
        },
      },
      grid: { left: 40, right: 16, top: 30, bottom: 24 },
      xAxis: {
        type: 'category',
        data: labels,
        axisTick: { show: false },
        axisLine: axisLineBase.axisLine,
        axisLabel: { ...axisLabelBase, interval: 0, rotate: labels.length > 4 ? 24 : 0 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { type: 'dashed' } },
        axisLabel: axisLabelBase,
        ...axisUnitName(t('retrievalLogs.unit.count')),
      },
      series: [
        {
          type: 'bar',
          data: buckets.map((bucket, index) => ({
            value: bucket.count,
            itemStyle: {
              color: colorFor(index),
              borderRadius: [3, 3, 0, 0],
            },
          })),
          barWidth: '50%',
        },
      ],
    };
  }, [stats, t]);

  return (
    <EChart
      option={option}
      height={160}
      ariaLabel={t('retrievalLogs.latencyDistribution')}
      testId="latency-bar-chart"
    />
  );
}

function HitRatePieChart({ stats }: { stats: RetrievalStatsResponse }) {
  const { t } = useTranslation();
  const option: EChartsOption = useMemo(() => {
    const { hitRate } = stats;
    return {
      tooltip: { trigger: 'item', formatter: '{b}: {c} ({d}%)' },
      legend: {
        show: true,
        bottom: 0,
        icon: 'circle',
        itemWidth: 8,
        itemHeight: 8,
        textStyle: { fontSize: 11, color: 'var(--color-text-secondary)' },
      },
      series: [
        {
          type: 'pie',
          radius: ['45%', '70%'],
          avoidLabelOverlap: false,
          label: { show: false },
          emphasis: {
            label: { show: true, fontSize: 14, fontWeight: 'bold' },
          },
          data: [
            {
              value: hitRate.hitRecall,
              name: t('retrievalLogs.hitRecall'),
              itemStyle: { color: LATENCY_GREEN },
            },
            {
              value: hitRate.emptyRecall,
              name: t('retrievalLogs.emptyRecall'),
              itemStyle: { color: LATENCY_RED },
            },
          ],
        },
      ],
    };
  }, [stats, t]);

  return (
    <EChart
      option={option}
      height={180}
      ariaLabel={t('retrievalLogs.recallComposition')}
      testId="hit-rate-pie-chart"
    />
  );
}

function QueryTrendChart({
  stats,
  rangeLabel,
}: {
  stats: RetrievalStatsResponse;
  rangeLabel: string;
}) {
  const { t } = useTranslation();
  const option: EChartsOption = useMemo(() => {
    const { volumeTrend } = stats;
    const pad = (n: number) => String(n).padStart(2, '0');
    const fmt = (ts: string, withDate: boolean) => {
      const d = new Date(ts);
      return withDate
        ? `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
        : `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    };
    const first = volumeTrend[0]?.ts;
    const last = volumeTrend[volumeTrend.length - 1]?.ts;
    // ≤24h 窗口用 HH:mm，跨天必须带日期否则无法区分桶。
    const intraday =
      !!first && !!last && +new Date(last) - +new Date(first) <= 24 * 3600_000;
    const labels = volumeTrend.map((p) => fmt(p.ts, !intraday));
    return {
      tooltip: {
        trigger: 'axis',
        formatter: (params: unknown) => {
          const list = params as Array<{ dataIndex: number }>;
          const p = volumeTrend[list[0].dataIndex];
          return `<div style="font-weight:600">${fmt(p.ts, true)}</div><div style="margin-top:4px">${t('retrievalLogs.unit.count')}：<b>${p.count}</b></div>`;
        },
      },
      grid: { left: 40, right: 16, top: 30, bottom: 24 },
      // 图表内缩放（ECharts 官方推荐交互）：滚轮缩放 / 拖拽平移，无滑条。
      dataZoom: [{ type: 'inside', zoomOnMouseWheel: true }],
      xAxis: {
        type: 'category',
        data: labels,
        axisLabel: { ...axisLabelBase, hideOverlap: true },
        axisTick: { show: false },
        axisLine: axisLineBase.axisLine,
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { type: 'dashed' } },
        axisLabel: axisLabelBase,
        ...axisUnitName(t('retrievalLogs.unit.count')),
      },
      series: [
        {
          type: 'line',
          data: volumeTrend.map((p) => p.count),
          smooth: true,
          symbol: 'circle',
          symbolSize: 4,
          lineStyle: { color: STATUS_COLORS.blue, width: 2 },
          itemStyle: { color: STATUS_COLORS.blue },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: 'rgba(59,130,246,0.3)' },
                { offset: 1, color: 'rgba(59,130,246,0.02)' },
              ],
            },
          },
        },
      ],
    };
  }, [stats, t]);

  return (
    <EChart
      option={option}
      height={160}
      ariaLabel={t('retrievalLogs.queryTrend', { range: rangeLabel })}
      testId="query-trend-chart"
    />
  );
}

function ActivityHeatmapChart({ stats }: { stats: RetrievalStatsResponse }) {
  const { t } = useTranslation();
  const option: EChartsOption = useMemo(() => {
    const { dailyActivity } = stats;

    // 将 UTC 小时转换为浏览器本地时区，与趋势图
    // 使用 new Date(ts)（隐式本地时区）保持一致。
    const utcOffsetHours = -(new Date().getTimezoneOffset() / 60);
    const days = [
      t('retrievalLogs.daySun'),
      t('retrievalLogs.dayMon'),
      t('retrievalLogs.dayTue'),
      t('retrievalLogs.dayWed'),
      t('retrievalLogs.dayThu'),
      t('retrievalLogs.dayFri'),
      t('retrievalLogs.daySat'),
    ];
    const hours = Array.from({ length: 24 }, (_, i) => `${i}`);
    const data: [number, number, number][] = dailyActivity.map((d) => {
      const localHour = (d.hour + utcOffsetHours + 24) % 24;
      let localDay = d.day;
      // 小时跨过午夜时星期前进一天
      if (d.hour + utcOffsetHours >= 24) localDay = (d.day + 1) % 7;
      else if (d.hour + utcOffsetHours < 0) localDay = (d.day + 6) % 7;
      return [localHour, localDay, d.count];
    });
    const maxCount = Math.max(...data.map((d) => d[2]), 1);

    return {
      tooltip: {
        position: 'top',
      },
      grid: { left: 40, right: 16, top: 8, bottom: 32 },
      xAxis: {
        type: 'category',
        data: hours,
        axisLabel: {
          interval: 5,
          ...axisLabelBase,
          formatter: (v: string) => `${v}${t('retrievalLogs.unit.hour')}`,
        },
        axisTick: { show: false },
        axisLine: axisLineBase.axisLine,
      },
      yAxis: {
        type: 'category',
        data: days,
        axisLabel: { ...axisLabelBase },
        axisTick: { show: false },
        axisLine: axisLineBase.axisLine,
      },
      visualMap: {
        min: 0,
        max: maxCount,
        calculable: false,
        orient: 'horizontal',
        left: 'center',
        bottom: 0,
        inRange: {
          color: HEAT_RAMP,
        },
        show: false,
      },
      series: [
        {
          type: 'heatmap',
          data,
          label: { show: false },
          emphasis: {
            itemStyle: { shadowBlur: 6, shadowColor: 'rgba(0,0,0,0.3)' },
          },
        },
      ],
    };
  }, [stats, t]);

  return (
    <EChart
      option={option}
      height={160}
      ariaLabel={t('retrievalLogs.activityHeatmap')}
      testId="activity-heatmap-chart"
    />
  );
}

function KpiCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-raised)] px-4 py-3">
      <div className="text-xs font-medium text-[var(--color-text-muted)]">
        {label}
      </div>
      <div className="mt-1 text-[22px] font-bold leading-none tracking-tight text-[var(--color-text-primary)]">
        {value}
      </div>
      {hint ? (
        <div className="mt-1 truncate text-[11px] text-[var(--color-text-tertiary)]">
          {hint}
        </div>
      ) : null}
    </div>
  );
}

export default function RetrievalStatsCharts({
  stats,
  rangeLabel,
  filtersActive,
}: Props) {
  const { t } = useTranslation();
  const { hitRate, volumeTrend } = stats;
  const totalQueries = volumeTrend.reduce((sum, point) => sum + point.count, 0);
  const weightedLatency = volumeTrend.reduce(
    (sum, point) => sum + point.avgLatency * point.count,
    0,
  );
  const avgLatency =
    totalQueries > 0 ? Math.round(weightedLatency / totalQueries) : 0;
  const hitRateValue =
    hitRate.total > 0
      ? Math.round((hitRate.hitRecall / hitRate.total) * 1000) / 10
      : 0;

  return (
    <div className="flex flex-col gap-3">
      {filtersActive && (
        <div className="flex items-start gap-1.5 text-[11px] leading-relaxed text-[var(--color-text-muted)]">
          <Info size={12} className="mt-0.5 shrink-0" />
          <span>{t('retrievalLogs.filtersNote')}</span>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          label={t('retrievalLogs.kpi.total')}
          value={String(hitRate.total)}
          hint={rangeLabel}
        />
        <KpiCard
          label={t('retrievalLogs.hitRate')}
          value={`${hitRateValue}%`}
          hint={t('retrievalLogs.kpi.hitHint')}
        />
        <KpiCard
          label={t('retrievalLogs.emptyRecall')}
          value={String(hitRate.emptyRecall)}
          hint={t('retrievalLogs.emptyRecallRateHint', {
            rate: hitRate.emptyRecallRate,
          })}
        />
        <KpiCard
          label={t('retrievalLogs.kpi.avgLatency')}
          value={avgLatency > 0 ? `${avgLatency}ms` : '—'}
          hint={t('retrievalLogs.kpi.avgLatencyHint')}
        />
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-raised)] p-4 lg:col-span-2">
          <div className="mb-2 text-xs font-medium text-[var(--color-text-muted)]">
            {t('retrievalLogs.queryTrend', { range: rangeLabel })}
          </div>
          <QueryTrendChart stats={stats} rangeLabel={rangeLabel} />
        </div>
        <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-raised)] p-4">
          <div className="mb-2 text-xs font-medium text-[var(--color-text-muted)]">
            {t('retrievalLogs.recallComposition')}
          </div>
          <HitRatePieChart stats={stats} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-raised)] p-4">
          <div className="mb-2 text-xs font-medium text-[var(--color-text-muted)]">
            {t('retrievalLogs.latencyDistribution')}
          </div>
          <LatencyBarChart stats={stats} />
          <div className="mt-1 text-[10px] leading-relaxed text-[var(--color-text-muted)]">
            {t('retrievalLogs.latencyDistributionHint')}
          </div>
        </div>
        <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-raised)] p-4 lg:col-span-2">
          <div className="mb-2 text-xs font-medium text-[var(--color-text-muted)]">
            {t('retrievalLogs.activityHeatmap')}
          </div>
          <ActivityHeatmapChart stats={stats} />
        </div>
      </div>
    </div>
  );
}
