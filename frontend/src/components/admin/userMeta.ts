import { STATUS_COLORS } from '../shared/statusColors';
import type { AdminUserRole } from '@/data/admin_users';

/** 角色在用户管理内的唯一视觉映射：徽标与弹窗共用，避免各写一套颜色。 */
export const ROLE_META: Record<
  AdminUserRole,
  { color: string; labelKey: string }
> = {
  admin: { color: STATUS_COLORS.violet, labelKey: 'admin.roles.admin' },
  auditor: { color: STATUS_COLORS.amber, labelKey: 'admin.roles.auditor' },
  member: { color: STATUS_COLORS.blue, labelKey: 'admin.roles.member' },
};

/** 后端返回的是自由字符串；未知值按普通成员处理，避免界面出现未翻译角色。 */
export function normalizeRole(role: string): AdminUserRole {
  if (role === 'admin' || role === 'auditor') return role;
  return 'member';
}

export function roleMeta(role: string) {
  return ROLE_META[normalizeRole(role)];
}
