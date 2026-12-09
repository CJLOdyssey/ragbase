import { STATUS_COLORS } from '../shared/statusColors';

export const LATENCY_GREEN = STATUS_COLORS.green;
export const LATENCY_AMBER = STATUS_COLORS.amber;
export const LATENCY_RED = STATUS_COLORS.red;

/**
 * “慢”只保留一套定义：2s 起预警、8s 起越界。
 * 8s 与质量监控默认 P95 SLO（max_p95_latency_ms=8000）对齐，
 * 避免同一系统在检索记录与质量监控里给出相反结论。
 */
export const LATENCY_SLOW_MS = 2000;
export const LATENCY_SLO_MS = 8000;

export function latencyColor(ms: number): string {
  if (ms < LATENCY_SLOW_MS) return LATENCY_GREEN;
  if (ms < LATENCY_SLO_MS) return LATENCY_AMBER;
  return LATENCY_RED;
}

export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.floor(p * sorted.length)),
  );
  return sorted[idx];
}
