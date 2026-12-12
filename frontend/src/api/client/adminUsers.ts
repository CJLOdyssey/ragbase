import api from './instance';

export type AdminUserRole = 'admin' | 'member' | 'auditor';
export type AdminUserStatus = 'active' | 'inactive';
export type AdminUserSortBy = 'created_at' | 'last_active';

export interface AdminUser {
  userId: string;
  email: string;
  name: string;
  role: string;
  isActive: boolean;
  createdAt: string;
  /** 最近一次成功认证/操作时间；从未活跃为 null。 */
  lastActiveAt?: string | null;
}

export interface AdminUserListResponse {
  users: AdminUser[];
  total: number;
}

export interface AdminUserListParams {
  page?: number;
  pageSize?: number;
  search?: string;
  role?: AdminUserRole;
  status?: AdminUserStatus;
  sortBy?: AdminUserSortBy;
  sortOrder?: 'asc' | 'desc';
}

/** 服务端全量聚合，与分页无关。 */
export interface AdminUserStats {
  total: number;
  active: number;
  inactive: number;
  admin: number;
  auditor: number;
  member: number;
}

export interface CreateAdminUserInput {
  email: string;
  name?: string;
  role: AdminUserRole;
}

export interface CreateAdminUserResult {
  user: AdminUser;
  temporaryPassword: string;
}

export interface BatchDeleteFailure {
  userId: string;
  code: string;
  message: string;
}

export interface BatchDeleteResult {
  deleted: string[];
  failed: BatchDeleteFailure[];
}

/** 获取用户列表；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function listAdminUsers(
  params: AdminUserListParams = {},
): Promise<AdminUserListResponse> {
  const { data } = await api.get('/admin/users', {
    params: {
      page: params.page,
      page_size: params.pageSize,
      search: params.search,
      role: params.role,
      status: params.status,
      sort_by: params.sortBy,
      sort_order: params.sortOrder,
    },
  });
  return data;
}

/** 获取用户管理 KPI；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function getAdminUserStats(): Promise<AdminUserStats> {
  const { data } = await api.get('/admin/users/stats');
  return data;
}

/** 新建用户；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function createAdminUser(
  input: CreateAdminUserInput,
): Promise<CreateAdminUserResult> {
  const { data } = await api.post('/admin/users', input);
  return data;
}

/** 变更用户角色；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function updateUserRole(userId: string, role: string): Promise<void> {
  await api.put(`/admin/users/${userId}/role`, { role });
}

/** 启停用户；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function updateUserStatus(userId: string, isActive: boolean): Promise<void> {
  await api.put(`/admin/users/${userId}/status`, { is_active: isActive });
}

/** 管理员重置用户密码；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function resetUserPassword(
  userId: string,
): Promise<{ temporaryPassword: string }> {
  const { data } = await api.post(`/admin/users/${userId}/reset-password`);
  return data;
}

/** 删除用户；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function deleteAdminUser(userId: string): Promise<void> {
  await api.delete(`/admin/users/${userId}`);
}

/** 逐条批量删除：服务端返回每个 id 的成败，不做级联删除。 */
export async function batchDeleteAdminUsers(
  ids: string[],
): Promise<BatchDeleteResult> {
  const { data } = await api.post('/admin/users/batch-delete', { ids });
  return data;
}
