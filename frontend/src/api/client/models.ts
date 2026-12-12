import api from './instance';

export interface ModelInfo {
  id: string;
  label: string;
  provider: string;
  type: string;
}

/** 获取模型列表；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function listModels(): Promise<ModelInfo[]> {
  const { data } = await api.get('/models');
  return data;
}
