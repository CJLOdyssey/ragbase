import api from './instance';

/** 检索范围：mine=仅本人，all=全站（仅审计角色可用）。 */
export type RetrievalScope = 'mine' | 'all';

export interface RetrievalLogSource {
  knowledge_item_id: string;
  knowledge_item_name: string;
  similarity: number;
  text?: string | null;
  knowledge_base_id?: string | null;
  knowledge_base_name?: string | null;
}

export interface RetrievalLogItem {
  id: string;
  query: string;
  sessionId: string | null;
  runId?: string | null;
  userId: string;
  userName: string | null;
  latencyMs: number;
  hitCount: number;
  topK: number;
  rerank: boolean;
  minScore: number | null;
  sources: RetrievalLogSource[] | null;
  createdAt: string;
}

export interface RetrievalLogListResponse {
  items: RetrievalLogItem[];
  total: number;
  page: number;
  pageSize: number;
  /** 下一页游标；为空表示已到末页。 */
  nextCursor?: string | null;
}

export interface RetrievalLogParams {
  page?: number;
  page_size?: number;
  /** 游标翻页：首屏不传，之后带上一页返回的 nextCursor。 */
  cursor?: string;
  empty_only?: boolean;
  max_latency_ms?: number;
  /** 查询内容关键词（大小写不敏感、模糊匹配）。 */
  q?: string;
  scope?: RetrievalScope;
  since_hours?: number;
  /** ISO 8601 —— 自定义绝对范围优先于 since_hours。 */
  since?: string;
  until?: string;
}

export async function listRetrievalLogs(
  params?: RetrievalLogParams,
): Promise<RetrievalLogListResponse> {
  const { data } = await api.get('/retrieval-logs', { params });
  return data;
}

export interface LatencyBucket {
  range: string;
  count: number;
  percentage: number;
}

export interface HitRateStats {
  total: number;
  emptyRecall: number;
  hitRecall: number;
  emptyRecallRate: number;
}

export interface VolumeTrendPoint {
  /** ISO 8601 时间桶起始时间（UTC）。 */
  ts: string;
  count: number;
  avgLatency: number;
}

export interface DailyActivity {
  day: number;
  hour: number;
  count: number;
}

export interface LatencyPercentiles {
  p50: number;
  p90: number;
  max: number;
}

export interface RetrievalStatsResponse {
  latencyDistribution: LatencyBucket[];
  hitRate: HitRateStats;
  volumeTrend: VolumeTrendPoint[];
  dailyActivity: DailyActivity[];
  /** 窗口级分位延迟（非当前页），与监控 SLO 口径一致。 */
  latencyPercentiles: LatencyPercentiles;
}

export interface RetrievalStatsParams {
  empty_only?: boolean;
  max_latency_ms?: number;
  q?: string;
  scope?: RetrievalScope;
  since_hours?: number;
  /** ISO 8601 —— 自定义绝对范围优先于 since_hours。 */
  since?: string;
  until?: string;
}

export async function getRetrievalStats(
  params?: RetrievalStatsParams,
): Promise<RetrievalStatsResponse> {
  const { data } = await api.get('/retrieval-logs/stats', { params });
  return data;
}

/** 导出参数：与列表筛选同源，不含分页。 */
export type RetrievalExportParams = Omit<
  RetrievalLogParams,
  'page' | 'page_size' | 'cursor'
>;

/**
 * 按当前筛选导出 CSV（后端上限 2000 条，UTF-8 BOM）。
 * 文件名优先取 Content-Disposition，缺失时回退到本地时间戳。
 */
export async function exportRetrievalLogs(
  params?: RetrievalExportParams,
): Promise<void> {
  const resp = await api.get('/retrieval-logs/export', {
    params,
    responseType: 'blob',
  });
  const blob = resp.data as Blob;
  const disposition: string | undefined = (
    resp.headers as Record<string, string>
  )?.['content-disposition'];
  let filename = `retrieval-logs-${new Date()
    .toISOString()
    .slice(0, 10)}.csv`;
  if (disposition) {
    const matched =
      /filename="([^"]+)"/.exec(disposition) ||
      /filename=([^;]+)/.exec(disposition);
    if (matched?.[1]) {
      try {
        filename = decodeURIComponent(matched[1].replace(/"/g, '').trim());
      } catch {
        // 文件名含非法转义序列时保持时间戳兜底，避免下载中断。
      }
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
