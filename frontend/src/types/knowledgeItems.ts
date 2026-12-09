export interface KnowledgeItem {
  id: string;
  name: string;
  knowledgeItemType: string;
  format?: string | null;
  sizeBytes: number;
  usageCount: number;
  indexed: boolean;
  /** 最近一次索引失败原因（后端持久化终态）；null/缺省 = 无失败 */
  indexError?: string | null;
  knowledgeBaseId?: string | null;
  tags?: string[];
  source?: string;
  sourceRef?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  chunkCount?: number | null;
}

export interface KnowledgeItemIndexResult {
  indexed: boolean;
  chunks: number;
}
