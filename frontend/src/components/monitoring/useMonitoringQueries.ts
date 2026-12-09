import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MonitoringThresholds, TimeRangeQuery } from '../../types/monitoring';
import {
  fetchHealthScoreHistory,
  fetchLatencyHeatmap,
  fetchLatencyScatter,
  fetchMonitoringSettings,
  fetchMonitoringSummary,
  fetchMonitoringTimeseries,
  updateMonitoringSettings,
} from '@/data/monitoring';

/** 主图时间刻度粒度：24h 内按小时，更长窗口按天；自定义范围按跨度判断。 */
export function isIntradayQuery(query: TimeRangeQuery): boolean {
  if (query.since && query.until) {
    const spanMs =
      new Date(query.until).getTime() - new Date(query.since).getTime();
    return spanMs <= 24 * 60 * 60 * 1000;
  }
  return query.window_hours > 0 && query.window_hours <= 24;
}

export function useMonitoringSummaryQuery(timeQuery: TimeRangeQuery) {
  return useQuery({
    queryKey: ['monitoring', timeQuery],
    queryFn: () => fetchMonitoringSummary(timeQuery),
  });
}

/** 用户级阈值配置：图表阈值线、健康分口径与首页提示共用。 */
export function useMonitoringSettingsQuery() {
  return useQuery({
    queryKey: ['monitoring-settings'],
    queryFn: fetchMonitoringSettings,
  });
}

export function useUpdateMonitoringSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (thresholds: MonitoringThresholds) =>
      updateMonitoringSettings(thresholds),
    onSuccess: () => {
      // 阈值影响汇总、趋势与告警，统一失效重取。
      queryClient.invalidateQueries({ queryKey: ['monitoring-settings'] });
      queryClient.invalidateQueries({ queryKey: ['monitoring'] });
      queryClient.invalidateQueries({ queryKey: ['monitoring-timeseries'] });
    },
  });
}

/** 健康分历史快照（小时级 beat 采样），驱动卡片内的趋势 sparkline。 */
export function useHealthScoreHistoryQuery(hours = 168, enabled = true) {
  return useQuery({
    queryKey: ['monitoring-health-history', hours],
    queryFn: () => fetchHealthScoreHistory(hours),
    // 快照每小时才写一条，无需频繁轮询。
    refetchInterval: 5 * 60 * 1000,
    // 全站视角没有对应的“全站历史”数据，不拿当前管理员个人曲线冒充。
    enabled,
  });
}

export function useMonitoringTimeseriesQuery(timeQuery: TimeRangeQuery) {
  // 预设窗口才请求上期序列（真·环比基线 + ghost 虚线）；自定义范围与全量无上期。
  const includePrevious = timeQuery.window_hours > 0 && !timeQuery.since;
  return useQuery({
    queryKey: ['monitoring-timeseries', timeQuery],
    queryFn: () => fetchMonitoringTimeseries(timeQuery, includePrevious),
  });
}

export function useLatencyHeatmapQuery(timeQuery: TimeRangeQuery) {
  return useQuery({
    queryKey: ['monitoring-latency-heatmap', timeQuery],
    queryFn: () => fetchLatencyHeatmap(timeQuery),
  });
}

export function useLatencyScatterQuery(timeQuery: TimeRangeQuery) {
  return useQuery({
    queryKey: ['monitoring-latency-scatter', timeQuery],
    queryFn: () => fetchLatencyScatter({ ...timeQuery, limit: 1000 }),
  });
}
