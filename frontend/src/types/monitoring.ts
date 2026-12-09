export interface RetrievalMetrics {
  total: number;
  empty_recall_count: number;
  empty_recall_rate: number;
  /** 超延迟 SLO 请求数与占比 —— 错误预算健康分的延迟维度数据源。 */
  slow_count: number;
  slow_rate: number;
  avg_hit_count: number | null;
  latency_p50_ms: number | null;
  latency_p95_ms: number | null;
  latency_p99_ms: number | null;
}

export interface FeedbackMetrics {
  total: number;
  good_count: number;
  bad_count: number;
  good_ratio: number | null;
  /** 窗口内成功完成的回答 run 数 —— 好评率的覆盖分母。 */
  answered_runs: number;
  /** 其中至少有一条评价的 run（按 run 去重，避免评价行数 > 回答数）。 */
  rated_answered_runs: number;
  /** 其中至少有一条好评的 run。 */
  good_rated_runs: number;
  /** 已评价 run / 回答 run；无回答样本时为 null。 */
  coverage_rate: number | null;
}

export interface QualityAlert {
  level: 'warning' | 'critical';
  code: string;
  current: number;
  threshold: number;
  /** 该告警属于哪个健康分因子，用于解释“哪一维拖低总分”。 */
  dimension?: HealthFactorKey;
}

export type HealthFactorKey = 'retrieval' | 'latency' | 'satisfaction';
export type MonitoringScope = 'me' | 'all';

export interface MonitoringThresholds {
  max_empty_recall_pct: number;
  max_p95_latency_ms: number;
  min_good_ratio: number;
}

export interface MonitoringFunnel {
  retrieval: {
    total: number;
    hit: number;
    empty: number;
    unit: 'retrievals';
  };
  feedback: {
    answered_runs: number;
    rated_runs: number;
    good_runs: number;
    /** 原始评价条数（可多于 run 数，用于解释口径差异）。 */
    rated_feedback_total: number;
    unit: 'runs';
  };
}

/** 服务端错误预算模型算出的单因子：分数即预算剩余百分比。 */
export interface HealthFactorPayload {
  key: HealthFactorKey;
  /** null = 该因子窗口内无样本。 */
  score: number | null;
  /** 重分配后的最终权重。 */
  weight: number;
}

/** 综合健康分（服务端计算，Google SRE 错误预算模型）。 */
export interface HealthScorePayload {
  score: number | null;
  factors: HealthFactorPayload[];
}

export interface MonitoringSummary {
  window_hours: number;
  /** 当前视角：本人 or 全站（管理员）。 */
  scope: MonitoringScope;
  knowledge_base_id: string | null;
  retrieval: RetrievalMetrics;
  feedback: FeedbackMetrics;
  /** 检索漏斗与反馈漏斗分开：前者单位为次数，后者为去重 run。 */
  funnel: MonitoringFunnel;
  health_score: HealthScorePayload;
  alerts: QualityAlert[];
  /** 本次计算生效的阈值（显式参数 > 用户配置 > 默认）。 */
  thresholds: MonitoringThresholds;
  /** 该视角下最近一次检索/反馈时间；空窗口提示用。 */
  latest_data_at: string | null;
}

export interface MonitoringSettingsResponse {
  thresholds: MonitoringThresholds;
  defaults: MonitoringThresholds;
  can_edit: boolean;
}

export interface HealthScoreHistoryPoint {
  ts: string;
  score: number | null;
}

export interface HealthScoreHistoryResponse {
  hours: number;
  points: HealthScoreHistoryPoint[];
}

export interface MonitoringPoint {
  /** 时间桶起始的 ISO 时间戳（对齐网格，从最旧 → 最新）。 */
  ts: string;
  retrievals: number;
  empty_count: number;
  avg_hits: number | null;
  avg_latency_ms: number | null;
  latency_p50_ms: number | null;
  latency_p95_ms: number | null;
  latency_p99_ms: number | null;
  good: number;
  bad: number;
}

export interface MonitoringTimeseries {
  window_hours: number;
  bucket_hours: number;
  points: MonitoringPoint[];
  /** 对齐的上期序列（include_previous=true 时返回），index 与 points 一一对应。 */
  previous_points: MonitoringPoint[] | null;
}

/** 监控页统一时间范围：预设窗口或自定义 since/until（ISO 字符串）。 */
export interface TimeRangeQuery {
  window_hours: number;
  since?: string;
  until?: string;
  /** 默认本人；管理员可切换全站。 */
  scope?: MonitoringScope;
  knowledge_base_id?: string;
}

export type ReviewStatus = 'pending' | 'resolved' | 'dismissed';
export type ReviewRootCause =
  'retrieval_miss' | 'wrong_answer' | 'bad_format' | 'other';

export interface BadFeedbackReview {
  status: ReviewStatus;
  root_cause: ReviewRootCause | null;
  note: string | null;
  updated_at: string | null;
}

export interface FeedbackSource {
  knowledge_item_id?: string;
  knowledge_item_name?: string;
  knowledge_base_id?: string;
  knowledge_base_name?: string;
  similarity?: number;
  text?: string;
}

export interface RelatedKnowledgeBase {
  id: string;
  name: string;
}

export interface BadFeedbackItem {
  feedback_id: string;
  run_id: string;
  query: string | null;
  answer: string | null;
  created_at: string | null;
  /** 评价时刻固化的引用来源（含正文片段与相似度）。 */
  sources: FeedbackSource[];
  /** 引用条目当前归属的知识库，用于两步内跳到可修复对象。 */
  related_knowledge_bases: RelatedKnowledgeBase[];
  review: BadFeedbackReview | null;
}

export interface BadFeedbackResponse {
  items: BadFeedbackItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface RootCauseEntry {
  cause: ReviewRootCause;
  count: number;
}

export interface RootCauseBreakdown {
  window_hours: number;
  total_bad: number;
  /** 未审查（无 review 记录或 status=pending）。 */
  pending: number;
  resolved: number;
  dismissed: number;
  causes: RootCauseEntry[];
}

export type TopQueryKind = 'empty' | 'slow';

export interface TopQueryItem {
  query: string;
  count: number;
  avg_latency_ms: number | null;
}

export interface TopQueriesResponse {
  window_hours: number;
  kind: TopQueryKind;
  items: TopQueryItem[];
}

export interface LatencyHeatmapPoint {
  ts: string;
  counts: number[];
}

export interface LatencyHeatmapResponse {
  window_hours: number;
  bucket_hours: number;
  bin_edges_ms: number[];
  points: LatencyHeatmapPoint[];
}

export interface LatencyScatterItem {
  ts: string;
  hits: number;
  latency_ms: number;
}

export interface LatencyScatterResponse {
  window_hours: number;
  total: number;
  sampled: number;
  items: LatencyScatterItem[];
}
