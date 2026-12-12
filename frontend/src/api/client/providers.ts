import client from './instance';

type ProviderCapability =
  | 'llm'
  | 'embedding'
  | 'tool'
  | 'rerank'
  | 'speech2text'
  | 'tts';

interface ProviderInfo {
  name: string;
  base_url: string;
  capabilities: ProviderCapability[];
  docs_url: string | null;
}

export type ProvidersMap = Record<string, ProviderInfo>;

/** 获取供应商列表；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function listProviders(): Promise<ProvidersMap> {
  const { data } = await client.get('/providers');
  return data;
}
