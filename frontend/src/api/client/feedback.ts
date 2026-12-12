import api from './instance';

/** 提交用户反馈；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function createFeedback(
  runId: string,
  rating: 'good' | 'bad',
): Promise<{ id: string }> {
  const { data } = await api.post(`/runs/${runId}/feedback`, { rating });
  return data;
}
