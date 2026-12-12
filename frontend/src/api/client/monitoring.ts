import type {
  BadFeedbackReview,
  BadFeedbackResponse,
  FeedbackSource,
  HealthScoreHistoryResponse,
  LatencyHeatmapResponse,
  LatencyScatterResponse,
  MonitoringSettingsResponse,
  MonitoringSummary,
  MonitoringThresholds,
  MonitoringTimeseries,
  RelatedKnowledgeBase,
  ReviewRootCause,
  ReviewStatus,
  RootCauseBreakdown,
  TimeRangeQuery,
  TopQueriesResponse,
  TopQueryKind,
} from '../../types/monitoring';
import api from './instance';

/** 获取质量监控汇总；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function fetchMonitoringSummary(
  range: TimeRangeQuery,
): Promise<MonitoringSummary> {
  const { data } = await api.get('/monitoring/summary', { params: range });
  return data;
}

/** 获取质量监控设置；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function fetchMonitoringSettings(): Promise<MonitoringSettingsResponse> {
  const { data } = await api.get('/monitoring/settings');
  return data;
}

/** 更新监控设置；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function updateMonitoringSettings(
  thresholds: MonitoringThresholds,
): Promise<MonitoringSettingsResponse> {
  const { data } = await api.put('/monitoring/settings', thresholds);
  return data;
}

/** 获取健康分历史；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function fetchHealthScoreHistory(
  hours: number,
): Promise<HealthScoreHistoryResponse> {
  const { data } = await api.get('/monitoring/health-score/history', {
    params: { hours },
  });
  return data;
}

/** 获取质量监控时序；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function fetchMonitoringTimeseries(
  range: TimeRangeQuery,
  includePrevious = false,
): Promise<MonitoringTimeseries> {
  const { data } = await api.get('/monitoring/timeseries', {
    params: { ...range, include_previous: includePrevious || undefined },
  });
  return data;
}

/** 获取差评根因；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function fetchRootCauses(
  range: TimeRangeQuery,
): Promise<RootCauseBreakdown> {
  const { data } = await api.get('/monitoring/root-causes', { params: range });
  return data;
}

/** 获取高频查询；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function fetchTopQueries(range: {
  window_hours: number;
  since?: string;
  until?: string;
  scope?: TimeRangeQuery['scope'];
  knowledge_base_id?: string;
  kind: TopQueryKind;
  limit?: number;
}): Promise<TopQueriesResponse> {
  const { data } = await api.get('/monitoring/top-queries', { params: range });
  return data;
}

/** 后端 Pydantic 响应模型使用 camelCase alias；这里统一转回前端 snake_case。 */
interface BadFeedbackWireItem {
  feedbackId: string;
  runId: string;
  query: string | null;
  answer: string | null;
  createdAt: string | null;
  sources?: FeedbackSource[];
  relatedKnowledgeBases?: RelatedKnowledgeBase[];
  review: BadFeedbackReview | null;
}

interface BadFeedbackWireResponse {
  items: BadFeedbackWireItem[];
  total: number;
  page: number;
  pageSize: number;
}

function normalizeBadFeedback(
  data: BadFeedbackWireResponse,
): BadFeedbackResponse {
  return {
    items: data.items.map((item) => ({
      feedback_id: item.feedbackId,
      run_id: item.runId,
      query: item.query,
      answer: item.answer,
      created_at: item.createdAt,
      sources: item.sources ?? [],
      related_knowledge_bases: item.relatedKnowledgeBases ?? [],
      review: item.review,
    })),
    total: data.total,
    page: data.page,
    page_size: data.pageSize,
  };
}

/** 获取差评列表；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function fetchBadFeedback(
  params: TimeRangeQuery & {
    status?: ReviewStatus;
    root_cause?: ReviewRootCause;
    page?: number;
    page_size?: number;
  },
): Promise<BadFeedbackResponse> {
  const { data } = await api.get<BadFeedbackWireResponse>(
    '/monitoring/bad-feedback',
    { params },
  );
  return normalizeBadFeedback(data);
}

/** 提交差评复核；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function reviewBadFeedback(
  feedbackId: string,
  body: {
    status: ReviewStatus;
    root_cause?: ReviewRootCause;
    note?: string;
  },
): Promise<BadFeedbackReview> {
  const { data } = await api.post<BadFeedbackReview>(
    `/monitoring/bad-feedback/${feedbackId}/review`,
    body,
  );
  return data;
}

/** 获取延迟热力图；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function fetchLatencyHeatmap(
  range: TimeRangeQuery,
): Promise<LatencyHeatmapResponse> {
  const { data } = await api.get('/monitoring/latency-heatmap', {
    params: range,
  });
  return data;
}

/** 获取延迟散点；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function fetchLatencyScatter(
  range: TimeRangeQuery & { limit?: number },
): Promise<LatencyScatterResponse> {
  const { data } = await api.get('/monitoring/latency-scatter', {
    params: range,
  });
  return data;
}
