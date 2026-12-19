import api from './instance';

export interface RetrievalSource {
  knowledgeItemId: string | null;
  knowledgeItemName: string | null;
  text: string;
  similarity: number;
}

export interface RetrievalTestResult {
  originalQuery: string;
  query: string;
  hitCount: number;
  embeddingConfigured: boolean;
  /** 本次请求实际应用的相似度阈值；null/缺省表示使用后端默认值。 */
  similarity?: number | null;
  sources: RetrievalSource[];
}

export type RetrievalMethod = 'hybrid' | 'semantic' | 'lexical';

export interface RetrievalTestParams {
  query: string;
  topK?: number;
  rerank?: boolean;
  rewrite?: boolean;
  /** 单次检索注入上下文的最大 token 数。 */
  limit?: number;
  knowledgeBaseId?: string | null;
  retrievalMethod?: RetrievalMethod;
  tags?: string[];
  /** 相似度阈值（0~1），对应 FastGPT searchTest 的 similarity 字段。 */
  similarity?: number;
}

/** 检索测试；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function testRetrieval(
  params: RetrievalTestParams,
): Promise<RetrievalTestResult> {
  const { data } = await api.post('/rag/test-retrieval', params);
  return data;
}
