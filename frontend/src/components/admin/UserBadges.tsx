import { StatusPill } from '../shared/list/badges';
import { useTranslation } from 'react-i18next';
import { roleMeta } from './userMeta';

/** 角色徽标：显示本地化角色名，颜色与角色选择弹窗同源。 */
export function RoleBadge({ role }: { role: string }) {
  const { t } = useTranslation();
  const meta = roleMeta(role);
  return <StatusPill label={t(meta.labelKey)} color={meta.color} />;
}

/** 账号状态徽标：与角色徽标保持同一高度与胶囊形状。 */
export function UserStatusPill({ isActive }: { isActive: boolean }) {
  const { t } = useTranslation();
  return (
    <StatusPill
      label={t(isActive ? 'admin.users.active' : 'admin.users.inactive')}
      color={isActive ? 'var(--color-success)' : 'var(--color-text-tertiary)'}
      dot
    />
  );
}
