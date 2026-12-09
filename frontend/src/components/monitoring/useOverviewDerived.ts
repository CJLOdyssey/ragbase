import { useMemo } from 'react';
import type { EChartsOption } from '../shared/EChart';
import { STATUS_COLORS } from '../shared/statusColors';
import { useTranslation } from 'react-i18next';
import type {
  MonitoringPoint,
  MonitoringThresholds,
} from '../../types/monitoring';
import {
  DANGER,
  hexA,
  latencyTrendOption,
  lineTrendOption,
  periodDelta,
  ratioDelta,
  volumeTrendOption,
  weightedDelta,
  withBreachRegions,
  withBreachTint,
  withThresholdLine,
} from './chartOptions';

/** 阈值缺省时的系统默认值（与后端 DEFAULT_THRESHOLDS 对齐）。 */
const DEFAULT_EMPTY_RECALL_THRESHOLD_PCT = 15;
const DEFAULT_P95_THRESHOLD_MS = 8000;

/** SLO 目标：95% 桶级 P95 ≤ 用户配置的延迟阈值（未达标时延迟卡副统计转红）。 */
export const SLO_TARGET_PCT = 95;

interface Params {
  points: MonitoringPoint[];
  prevPoints: MonitoringPoint[] | null;
  intraday: boolean;
  /** 服务端返回的生效阈值；未加载完成时用系统默认值兜底。 */
  thresholds: MonitoringThresholds | null;
}

/**
 * 总览面板的展示派生层：四张核心趋势图的 ECharts option
 * 与 SLO 达成率。数据获取在面板，图形编码在此，互不掺杂。
 */
export function useOverviewDerived({
  points,
  prevPoints,
  intraday,
  thresholds,
}: Params) {
  const { t } = useTranslation();
  const emptyLabel = t('common.noData', { defaultValue: '暂无数据' });
  const emptyThreshold =
    thresholds?.max_empty_recall_pct ?? DEFAULT_EMPTY_RECALL_THRESHOLD_PCT;
  const p95Threshold =
    thresholds?.max_p95_latency_ms ?? DEFAULT_P95_THRESHOLD_MS;

  // 检索量图只承载流量语义：不叠加空召回告警点（与好评率图的同一条件标记重复）。
  const volumeChartOption: EChartsOption = useMemo(
    () =>
      volumeTrendOption({
        points,
        prevPoints,
        labels: {
          retrievals: t('monitoring.chartQualityLabel'),
          prevPeriod: t('monitoring.prevPeriod'),
        },
        intraday,
        emptyLabel,
      }),
    [points, prevPoints, intraday, t, emptyLabel],
  );

  const goodRateOf = (p: MonitoringPoint): number | null =>
    p.good + p.bad > 0 ? (p.good / (p.good + p.bad)) * 100 : null;
  const emptyRateOf = (p: MonitoringPoint): number | null =>
    p.retrievals > 0 ? (p.empty_count / p.retrievals) * 100 : null;

  // 好评率与空召回极性相反（一涨一跌为好），拆成两张 small multiples：
  // 各自独立 Y 轴刻度，避免共享 0-100% 轴造成的极性误读与量纲压缩。
  const goodRateChartOption: EChartsOption = useMemo(
    () =>
      lineTrendOption({
        points,
        prevPoints,
        pick: goodRateOf,
        color: STATUS_COLORS.green,
        labels: {
          series: t('monitoring.kpiGoodRate'),
          prevPeriod: t('monitoring.prevPeriod'),
        },
        formatValue: (v) => `${v.toFixed(1)}%`,
        intraday,
        emptyLabel,
      }),
    [points, prevPoints, intraday, t, emptyLabel],
  );

  // Y 上界取 max(阈值×1.5, 观测峰值向上取整)，保证警戒线不越出绘图区。
  const emptyRecallMax = useMemo(() => {
    const observed = points
      .map(emptyRateOf)
      .filter((v): v is number => v != null);
    const peak = observed.length > 0 ? Math.max(...observed) : 0;
    return Math.ceil(
      Math.max(emptyThreshold * 1.5, peak * 1.1) / 5,
    ) * 5;
  }, [points, emptyThreshold]);

  // 柱状编码：空召回是"逐桶对照阈值判定"的离散指标；警戒线回答"限值多少"，
  // 越线桶整柱变红（Grafana thresholdsStyle "series" 模式）回答"何时超的"。
  const emptyRecallChartOption: EChartsOption = useMemo(
    () =>
      withBreachTint(
        withThresholdLine(
          lineTrendOption({
            points,
            pick: emptyRateOf,
            color: STATUS_COLORS.amber,
            labels: {
              series: t('monitoring.retrieval.emptyRecall'),
              prevPeriod: t('monitoring.prevPeriod'),
            },
            formatValue: (v) => `${v.toFixed(1)}%`,
            intraday,
            yAxisMin: 0,
            yAxisMax: emptyRecallMax,
            asBars: true,
          }),
          t('monitoring.retrieval.emptyRecall'),
          {
            yAxis: emptyThreshold,
            label: `${t('monitoring.chartThreshold')} ${emptyThreshold}%`,
          },
        ),
        points,
        {
          targetSeriesName: t('monitoring.retrieval.emptyRecall'),
          valueAt: emptyRateOf,
          breached: (p) => {
            const rate = emptyRateOf(p);
            return rate != null && rate > emptyThreshold;
          },
          color: hexA(DANGER, 0.85),
        },
      ),
    [points, intraday, emptyRecallMax, emptyThreshold, t],
  );

  // 延迟带图：带体为堆叠面积、颜色无法直接落在几何上，
  // P95 越线时段铺半透明底纹（Grafana alert regions 模式）。
  const latencyChartOption: EChartsOption = useMemo(
    () =>
      withBreachRegions(
        latencyTrendOption({
          points,
          p95ThresholdMs: p95Threshold,
          labels: {
            avgLatency: t('monitoring.kpiAvgLatency'),
            bandLabel: 'P50–P95',
            p99Label: t('monitoring.retrieval.p99'),
            threshold: t('monitoring.chartThreshold'),
          },
          intraday,
          emptyLabel,
        }),
        '__band_top',
        points,
        {
          breached: (p) =>
            p.latency_p95_ms != null && p.latency_p95_ms > p95Threshold,
        },
      ),
    [points, intraday, p95Threshold, t, emptyLabel],
  );

  // SLO 达成率：窗口内有样本的桶中，桶级 P95 ≤ 当前延迟阈值的占比。
  const sloPct = useMemo(() => {
    const sampled = points.filter((p) => p.latency_p95_ms != null);
    if (sampled.length === 0) return null;
    const met = sampled.filter(
      (p) => (p.latency_p95_ms as number) <= p95Threshold,
    ).length;
    return Math.round((met / sampled.length) * 100);
  }, [points, p95Threshold]);

  // 周期环比：当前窗口 vs 后端返回的对齐上期（预设窗口才有）。
  // 总量走加总；比率类分子分母各自跨桶加总（ratio-of-sums，空桶不入分母）；
  // 均值类按检索次数加权——零样本桶一律不参与，杜绝稀释失真。
  const deltas = useMemo(() => {
    const prev = prevPoints ?? [];
    return {
      total: periodDelta(
        points.map((p) => p.retrievals),
        prev.map((p) => p.retrievals),
      ),
      emptyRecall: ratioDelta(
        points.map((p) => p.empty_count),
        points.map((p) => p.retrievals),
        prev.map((p) => p.empty_count),
        prev.map((p) => p.retrievals),
      ),
      goodRate: ratioDelta(
        points.map((p) => p.good),
        points.map((p) => p.good + p.bad),
        prev.map((p) => p.good),
        prev.map((p) => p.good + p.bad),
      ),
      latency: weightedDelta(
        points.map((p) => p.avg_latency_ms),
        points.map((p) => p.retrievals),
        prev.map((p) => p.avg_latency_ms),
        prev.map((p) => p.retrievals),
      ),
    };
  }, [points, prevPoints]);

  return {
    volumeChartOption,
    goodRateChartOption,
    emptyRecallChartOption,
    latencyChartOption,
    totalDelta: deltas.total,
    emptyRecallDelta: deltas.emptyRecall,
    goodRateDelta: deltas.goodRate,
    latDelta: deltas.latency,
    sloPct,
  };
}
