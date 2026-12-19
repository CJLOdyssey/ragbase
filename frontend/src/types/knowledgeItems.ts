export interface KnowledgeItem {
  id: string;
  name: string;
  knowledgeItemType: string;
  format?: string | null;
  sizeBytes: number;
  usageCount: number;
  indexed: boolean;
  /** 后端持久化的索引阶段：pending | queued | processing | indexed | failed */
  indexStatus?: 'pending' | 'queued' | 'processing' | 'indexed' | 'failed';
  /** 最近一次索引失败原因（后端持久化终态）；null/缺省 = 无失败 */
  indexError?: string | null;
  knowledgeBaseId?: string | null;
  tags?: string[];
  source?: string;
  sourceRef?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  chunkCount?: number | null;
  /** 上次导入/重训时提交的解析参数快照；缺省 = 尚未提交过参数 */
  parseConfig?: Record<string, unknown> | null;
  /** 最近一次解析出的原文长度（FastGPT rawTextLength）；历史数据为空。 */
  rawTextLength?: number | null;
}

export interface KnowledgeItemIndexResult {
  indexed: boolean;
  chunks: number;
}
