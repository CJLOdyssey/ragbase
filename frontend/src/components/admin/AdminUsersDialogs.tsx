import ConfirmDialog from '../shared/ConfirmDialog';
import MobileModal from '../shared/MobileModal';
import type { AdminUser } from '@/data/admin_users';
import UiButton from '@/ui/button';
import { Avatar } from 'antd';
import { useTranslation } from 'react-i18next';
import InviteUserModal, { type InviteRole } from './InviteUserModal';
import RoleEditDialog from './RoleEditDialog';
import TempPasswordModal from './TempPasswordModal';
import { RoleBadge, UserStatusPill } from './UserBadges';
import { formatUserTimestamp, getUserDisplayIdentity } from './userFormat';

export interface Credentials {
  title: string;
  email: string;
  password: string;
}

export type BatchActionId = 'disable' | 'delete';

export interface AdminUsersDialogsProps {
  roleTarget: AdminUser | null;
  roleSubmitting: boolean;
  statusTarget: AdminUser | null;
  resetTarget: AdminUser | null;
  deleteTarget: AdminUser | null;
  detailUser: AdminUser | null;
  inviteOpen: boolean;
  inviteSubmitting: boolean;
  credentials: Credentials | null;
  batchAction: BatchActionId | null;
  batchCount: number;
  onCloseRole: () => void;
  onConfirmRole: (role: InviteRole) => void;
  onCloseStatus: () => void;
  onConfirmStatus: () => void;
  onCloseReset: () => void;
  onConfirmReset: () => void;
  onCloseDelete: () => void;
  onConfirmDelete: () => void;
  onCloseDetail: () => void;
  onCloseInvite: () => void;
  onInvite: (email: string, role: InviteRole, name?: string) => void;
  onCloseCredentials: () => void;
  onCloseBatch: () => void;
  onConfirmBatch: (action: BatchActionId) => void;
}

/** 用户管理页的弹窗编排：角色、状态、重置、删除、详情、新建与批量确认。 */
export default function AdminUsersDialogs({
  roleTarget,
  roleSubmitting,
  statusTarget,
  resetTarget,
  deleteTarget,
  detailUser,
  inviteOpen,
  inviteSubmitting,
  credentials,
  batchAction,
  batchCount,
  onCloseRole,
  onConfirmRole,
  onCloseStatus,
  onConfirmStatus,
  onCloseReset,
  onConfirmReset,
  onCloseDelete,
  onConfirmDelete,
  onCloseDetail,
  onCloseInvite,
  onInvite,
  onCloseCredentials,
  onCloseBatch,
  onConfirmBatch,
}: AdminUsersDialogsProps) {
  const { t } = useTranslation();

  return (
    <>
      {roleTarget && (
        <RoleEditDialog
          user={roleTarget}
          submitting={roleSubmitting}
          onClose={onCloseRole}
          onConfirm={onConfirmRole}
        />
      )}

      {statusTarget && (
        <ConfirmDialog
          title={t('admin.users.confirmStatusChange')}
          message={`${statusTarget.email} → ${
            statusTarget.isActive
              ? t('admin.users.inactive')
              : t('admin.users.active')
          }`}
          danger={statusTarget.isActive}
          onConfirm={onConfirmStatus}
          onCancel={onCloseStatus}
        />
      )}

      {resetTarget && (
        <ConfirmDialog
          title={t('admin.users.resetPassword')}
          message={t('admin.users.resetPasswordConfirm', {
            email: resetTarget.email,
          })}
          onConfirm={onConfirmReset}
          onCancel={onCloseReset}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          title={t('admin.users.deleteTitle')}
          message={t('admin.users.deleteConfirm', {
            email: deleteTarget.email,
          })}
          danger
          onConfirm={onConfirmDelete}
          onCancel={onCloseDelete}
        />
      )}

      {detailUser && (
        <UserDetailModal user={detailUser} onClose={onCloseDetail} />
      )}

      {inviteOpen && (
        <InviteUserModal
          submitting={inviteSubmitting}
          onClose={onCloseInvite}
          onInvite={onInvite}
        />
      )}

      {credentials && (
        <TempPasswordModal
          title={credentials.title}
          email={credentials.email}
          password={credentials.password}
          onClose={onCloseCredentials}
        />
      )}

      {batchAction ? (
        <ConfirmDialog
          title={t(
            batchAction === 'delete'
              ? 'admin.users.batchDelete'
              : 'admin.users.batchDisable',
          )}
          message={t(
            batchAction === 'delete'
              ? 'admin.users.batchDeleteConfirm'
              : 'admin.users.batchConfirm',
            { count: batchCount },
          )}
          danger
          onConfirm={() => onConfirmBatch(batchAction)}
          onCancel={onCloseBatch}
        />
      ) : null}
    </>
  );
}

function UserDetailModal({
  user,
  onClose,
}: {
  user: AdminUser;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const identity = getUserDisplayIdentity(user.name, user.email);
  const rows = [
    {
      label: t('admin.users.lastActive'),
      value: user.lastActiveAt
        ? formatUserTimestamp(user.lastActiveAt, locale)
        : t('admin.users.neverActive'),
    },
    {
      label: t('admin.users.createdAt'),
      value: formatUserTimestamp(user.createdAt, locale),
    },
  ];
  return (
    <MobileModal
      open
      onClose={onClose}
      size="sm"
      title={t('admin.users.userDetails')}
      footer={
        <UiButton variant="primary" onClick={onClose}>
          {t('common.close')}
        </UiButton>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="flex items-center gap-3">
          <Avatar
            size={44}
            style={{
              background: 'var(--color-surface-hover)',
              border: '1px solid var(--color-border-subtle)',
              color: 'var(--color-text-primary)',
              fontWeight: 700,
              flexShrink: 0,
            }}
          >
            {identity.initial}
          </Avatar>
          <div className="min-w-0 flex-1" title={user.email}>
            <div
              className={`truncate text-[14px] font-semibold text-[var(--color-text-primary)] ${
                identity.derived ? 'font-mono text-[12.5px]' : ''
              }`}
            >
              {identity.primary}
            </div>
            <div className="truncate font-mono text-[12px] text-[var(--color-text-muted)]">
              {identity.secondary}
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <RoleBadge role={user.role} />
            <UserStatusPill isActive={user.isActive} />
          </div>
        </div>

        <dl className="m-0 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {rows.map((row) => (
            <div
              key={row.label}
              className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface)] px-3.5 py-3"
            >
              <dt className="text-[11.5px] font-medium text-[var(--color-text-muted)]">
                {row.label}
              </dt>
              <dd className="m-0 mt-1 font-mono text-[12.5px] text-[var(--color-text-primary)]">
                {row.value}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </MobileModal>
  );
}
