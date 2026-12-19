import { useState } from 'react';
import MobileModal, { ModalFooter } from '../shared/MobileModal';
import type { AdminUser, AdminUserRole } from '@/data/admin_users';
import UiSelect from '@/ui/select';
import { useTranslation } from 'react-i18next';
import { normalizeRole, ROLE_META } from './userMeta';

export interface RoleEditDialogProps {
  user: AdminUser;
  submitting?: boolean;
  onClose: () => void;
  onConfirm: (role: AdminUserRole) => void;
}

const ROLE_OPTIONS: AdminUserRole[] = ['member', 'auditor', 'admin'];

/**
 * 角色修改弹窗 —— 显式三选一。
 *
 * 角色编辑需要区分 admin / auditor / member 三档，避免编辑时误提升权限。
 * 这里以用户当前角色为默认值，保存时提交用户真正选择的角色。
 */
export default function RoleEditDialog({
  user,
  submitting = false,
  onClose,
  onConfirm,
}: RoleEditDialogProps) {
  const { t } = useTranslation();
  const [role, setRole] = useState<AdminUserRole>(normalizeRole(user.role));

  return (
    <MobileModal
      open
      mode="sheet"
      onClose={onClose}
      title={t('admin.users.roleEditTitle')}
      width={420}
      footer={
        <ModalFooter
          cancelLabel={t('admin.invite.cancel')}
          confirmLabel={t('confirm.confirm')}
          onCancel={onClose}
          onConfirm={() => onConfirm(role)}
          loading={submitting}
        />
      }
    >
      <div className="flex flex-col gap-4 py-1">
        <div className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface)] px-3.5 py-3">
          <div className="text-xs font-medium text-[var(--color-text-muted)]">
            {t('admin.users.user')}
          </div>
          <div className="mt-1 break-all text-sm font-medium text-[var(--color-text-primary)]">
            {user.name || user.email}
          </div>
          <div className="mt-0.5 break-all font-mono text-xs text-[var(--color-text-muted)]">
            {user.email}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="role-edit-select"
            className="text-xs font-medium text-[var(--color-text-secondary)]"
          >
            {t('admin.users.role')}
          </label>
          <UiSelect
            id="role-edit-select"
            value={role}
            onChange={(event) => setRole(normalizeRole(event.target.value))}
            aria-label={t('admin.users.roleSelect')}
            className="h-9 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 pr-8 text-sm text-[var(--color-text-primary)] outline-none transition-colors focus:border-[var(--accent-45)] focus:shadow-[var(--focus-ring)]"
          >
            {ROLE_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {t(ROLE_META[option].labelKey)}
              </option>
            ))}
          </UiSelect>
          <span className="text-xs leading-5 text-[var(--color-text-muted)]">
            {t('admin.users.roleHint')}
          </span>
        </div>
      </div>
    </MobileModal>
  );
}
