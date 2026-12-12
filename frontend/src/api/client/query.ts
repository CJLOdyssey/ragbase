import api from './instance';

export interface RewriteRequest {
  query: string;
  history?: Array<{ role: string; content: string }>;
  session_id?: string;
}

export interface RewriteResponse {
  rewritten_query: string;
  original_query: string;
}

/** AI 改写查询；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function rewriteQuery(req: RewriteRequest): Promise<RewriteResponse> {
  const { data } = await api.post('/query/rewrite', req);
  return data;
}
