import api from './instance';

export interface VersionItem {
  id: string;
  version_num: number;
  snapshot: Record<string, unknown>;
  created_by: string | null;
  created_at: string;
}

/** 获取版本列表；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function listVersions(
  resourceType: string,
  resourceId: string,
  limit: number = 50,
): Promise<VersionItem[]> {
  const { data } = await api.get(`/versions/${resourceType}/${resourceId}`, {
    params: { limit },
  });
  return data;
}

/** 获取版本详情；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function getVersionDetail(
  versionId: string,
): Promise<VersionItem> {
  const { data } = await api.get(`/versions/detail/${versionId}`);
  return data;
}
