import api from './instance';

export interface ModelAdvancedConfig {
  caps: string[];
  context: { input: string; output: string };
  params: Record<string, string>;
  enabled?: boolean;
}

export type AdvancedConfigMap = Record<string, ModelAdvancedConfig>;

export interface KeyItem {
  id: string;
  provider: string;
  capabilities: string[];
  /** 密钥显示名（资源标识，可在编辑弹窗重命名；不参与模型路由） */
  label: string;
  key_masked: string;
  base_url: string | null;
  models: string[];
  model_types?: Record<string, string> | null;
  advanced_config?: AdvancedConfigMap | null;
  is_active: boolean;
  is_default: boolean;
  status?: 'ok' | 'decrypt_failed' | string;
  decryption_error?: boolean;
  last_used_at: string | null;
  created_at: string | null;
}

/** 密钥连通测试；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export function isKeyUsable(key: KeyItem): boolean {
  return (
    key.is_active &&
    !key.decryption_error &&
    key.status !== 'decrypt_failed'
  );
}

/** 获取密钥列表；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function listKeys(): Promise<KeyItem[]> {
  const { data } = await api.get('/keys');
  return data;
}

/** 新建 API 密钥；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function createKey(cfg: {
  provider: string;
  capabilities?: string[];
  /** 可选：缺省时由服务端按供应商生成默认显示名 */
  label?: string;
  api_key: string;
  base_url?: string;
  models?: string[];
  model_types?: Record<string, string>;
  advanced_config?: AdvancedConfigMap;
  is_default?: boolean;
}): Promise<KeyItem> {
  const { data } = await api.post('/keys', cfg);
  return data;
}

/** 更新密钥；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function updateKey(
  id: string,
  cfg: {
    capabilities?: string[];
    label?: string;
    api_key?: string;
    base_url?: string;
    models?: string[];
    model_types?: Record<string, string>;
    advanced_config?: AdvancedConfigMap;
    is_active?: boolean;
    is_default?: boolean;
  },
): Promise<KeyItem> {
  const { data } = await api.put(`/keys/${id}`, cfg);
  return data;
}

export interface ModelStatusResult {
  id: string;
  model: string;
  enabled: boolean;
  advanced_config: AdvancedConfigMap;
}

/** 启用/停用模型；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function setModelEnabled(
  id: string,
  model: string,
  enabled: boolean,
): Promise<ModelStatusResult> {
  const { data } = await api.patch(`/keys/${id}/models/status`, {
    model,
    enabled,
  });
  return data;
}

/** 删除 API 密钥；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function deleteKey(id: string): Promise<void> {
  await api.delete(`/keys/${id}`);
}

/** 密钥连通测试；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function testKeyConnection(
  id: string,
  model?: string,
): Promise<{ success: boolean; message: string; latency_ms?: number | null }> {
  const { data } = await api.post(
    `/keys/${id}/test`,
    undefined,
    model ? { params: { model } } : undefined,
  );
  return data;
}

export interface KeyUsageDay {
  date: string;
  requests: number;
  tokens: number;
}

/** 获取密钥每日用量；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function getKeyUsageDaily(params: {
  from: string;
  to: string;
  keyId?: string;
  model?: string;
}): Promise<{
  from: string;
  to: string;
  total_requests: number;
  total_tokens: number;
  days: KeyUsageDay[];
}> {
  const { data } = await api.get('/keys/usage/daily', {
    params: {
      from: params.from,
      to: params.to,
      key_id: params.keyId || undefined,
      model: params.model || undefined,
    },
  });
  return data;
}

/** 按供应商拉取模型；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function fetchModelsFromProvider(cfg: {
  api_key: string;
  base_url?: string;
  provider?: string;
}): Promise<{
  success: boolean;
  models: string[];
  types?: Record<string, string>;
  message?: string;
}> {
  const { data } = await api.post('/keys/fetch-models', cfg);
  return data;
}

/** 按密钥拉取可用模型；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function fetchModelsFromKey(keyId: string): Promise<{
  success: boolean;
  models: string[];
  types?: Record<string, string>;
  message?: string;
}> {
  const { data } = await api.post(`/keys/${keyId}/fetch-models`);
  return data;
}
