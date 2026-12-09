import { useState } from 'react';
import { ChevronDown, ChevronUp, MoreHorizontal } from '@/components/icons/modules';
import type { AdminUser } from '@/data/admin_users';
import UiButton from '@/ui/button';
import { Avatar, Checkbox } from 'antd';
import { useTranslation } from 'react-i18next';
import UserActionSheet from './UserActionSheet';
import { RoleBadge, UserStatusPill } from './UserBadges';
import {
  formatUserActivity,
  formatUserDate,
  formatUserTimestamp,
  getUserDisplayIdentity,
} from './userFormat';

export interface UserMobileListProps {
  users: AdminUser[];
  selectedIds: Set<string>;
  sortField: 'createdAt' | 'lastActive';
  sortDir: 'asc' | 'desc';
  onSort: (field: string) => void;
  onToggleSelect: (userId: string, checked: boolean) => void;
  onToggleSelectAll: (checked: boolean) => void;
  onEditRole: (user: AdminUser) => void;
  onToggleStatus: (user: AdminUser) => void;
  onResetPassword: (user: AdminUser) => void;
  onView: (user: AdminUser) => void;
  onDelete: (user: AdminUser) => void;
}

function SortChip({
  active,
  dir,
  label,
  onClick,
}: {
  active: boolean;
  dir: 'asc' | 'desc';
  label: string;
  onClick: () => void;
}) {
  return (
    <UiButton
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex h-7 items-center gap-1 rounded-md border-none px-2.5 text-[11.5px] transition-colors ${
        active
          ? 'bg-[var(--color-accent)] text-[var(--color-text-on-accent)]'
          : 'bg-transparent text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-primary)]'
      }`}
    >
      {label}
      {active ? (
        dir === 'asc' ? (
          <ChevronUp size={12} />
        ) : (
          <ChevronDown size={12} />
        )
      ) : null}
    </UiButton>
  );
}

/**
 * 窄屏用户卡片列表：把 7 列表格拆成单卡。
 * 768px 以上按两列排布，角色/状态与时间合并成一行，行高比原先三行堆叠低约 40%，
 * 1100px 下同屏可见条数接近桌面表格。
 */
export default function UserMobileList({
  users,
  selectedIds,
  sortField,
  sortDir,
  onSort,
  onToggleSelect,
  onToggleSelectAll,
  onEditRole,
  onToggleStatus,
  onResetPassword,
  onView,
  onDelete,
}: UserMobileListProps) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  // 卡片列表在 768–1199 也走锚定菜单，因此同样记录触发按钮的矩形。
  const [actionTarget, setActionTarget] = useState<{
    user: AdminUser;
    anchor: DOMRect;
  } | null>(null);
  const allSelected =
    users.length > 0 && users.every((user) => selectedIds.has(user.userId));
  const someSelected = users.some((user) => selectedIds.has(user.userId));

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border-subtle)] px-4 py-2">
        <Checkbox
          checked={allSelected}
          indeterminate={!allSelected && someSelected}
          onChange={(event) => onToggleSelectAll(event.target.checked)}
          aria-label={t('admin.users.selectAll')}
        >
          {t('admin.users.selectAll')}
        </Checkbox>

        <div className="flex items-center gap-0.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-0.5">
          <SortChip
            active={sortField === 'lastActive'}
            dir={sortDir}
            label={t('admin.users.lastActive')}
            onClick={() => onSort('lastActive')}
          />
          <SortChip
            active={sortField === 'createdAt'}
            dir={sortDir}
            label={t('admin.users.createdAt')}
            onClick={() => onSort('createdAt')}
          />
        </div>
      </div>

      <ul className="m-0 grid list-none grid-cols-1 gap-px bg-[var(--color-border-subtle)] p-0 min-[900px]:grid-cols-2">
        {users.map((user) => {
          const identity = getUserDisplayIdentity(user.name, user.email);
          const selected = selectedIds.has(user.userId);
          return (
            <li
              key={user.userId}
              className={`flex items-start gap-2.5 px-3.5 py-2.5 transition-colors ${
                selected
                  ? 'bg-[color-mix(in_srgb,var(--color-accent)_6%,var(--color-surface-raised))]'
                  : 'bg-[var(--color-surface-raised)]'
              }`}
            >
              <Checkbox
                checked={selected}
                onChange={(event) =>
                  onToggleSelect(user.userId, event.target.checked)
                }
                aria-label={t('admin.users.selectUser', { name: user.email })}
                className="mt-2 shrink-0"
              />

              <Avatar
                size={30}
                className="mt-0.5 shrink-0"
                style={{
                  background: 'var(--color-surface-hover)',
                  border: '1px solid var(--color-border-subtle)',
                  color: 'var(--color-text-primary)',
                  fontWeight: 700,
                  fontSize: 13,
                }}
              >
                {identity.initial}
              </Avatar>

              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0" title={user.email}>
                    <div
                      className={`truncate text-[13.5px] font-medium leading-5 text-[var(--color-text-primary)] ${
                        identity.derived ? 'font-mono text-[12.5px]' : ''
                      }`}
                    >
                      {identity.primary}
                    </div>
                    <div className="truncate font-mono text-[11px] leading-4 text-[var(--color-text-muted)]">
                      {identity.secondary}
                    </div>
                  </div>
                  <UiButton
                    type="button"
                    className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-[var(--color-border)] bg-transparent text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-primary)]"
                    aria-label={t('admin.users.moreActions')}
                    onClick={(event) =>
                      setActionTarget({
                        user,
                        anchor: event.currentTarget.getBoundingClientRect(),
                      })
                    }
                  >
                    <MoreHorizontal size={14} />
                  </UiButton>
                </div>

                <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1">
                  <RoleBadge role={user.role} />
                  <UserStatusPill isActive={user.isActive} />
                  <span
                    className="whitespace-nowrap text-[11px] leading-4 text-[var(--color-text-muted)]"
                    title={
                      user.lastActiveAt
                        ? formatUserTimestamp(user.lastActiveAt, locale)
                        : undefined
                    }
                  >
                    {t('admin.users.lastActiveShort')}{' '}
                    {user.lastActiveAt
                      ? formatUserActivity(user.lastActiveAt, locale)
                      : t('admin.users.neverActive')}
                  </span>
                  <span
                    className="whitespace-nowrap text-[11px] leading-4 text-[var(--color-text-muted)]"
                    title={`${t('admin.users.createdAt')}: ${formatUserDate(
                      user.createdAt,
                      locale,
                    )}`}
                  >
                    {t('admin.users.createdShort')}{' '}
                    {formatUserDate(user.createdAt, locale)}
                  </span>
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      <UserActionSheet
        user={actionTarget?.user ?? null}
        anchor={actionTarget?.anchor ?? null}
        onClose={() => setActionTarget(null)}
        onEditRole={onEditRole}
        onToggleStatus={onToggleStatus}
        onResetPassword={onResetPassword}
        onView={onView}
        onDelete={onDelete}
      />
    </div>
  );
}
