import { useState } from 'react';
import { DataTable, type DataTableColumn } from '../shared/list';
import { MoreHorizontal } from '@/components/icons/modules';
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
import UserMobileList from './UserMobileList';
import { useIsMobile, useMediaQuery } from '../../hooks/useMediaQuery';

export interface UserTableProps {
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

function CellCenter({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 items-center justify-center text-center">
      {children}
    </div>
  );
}

export default function UserTable(props: UserTableProps) {
  const {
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
  } = props;
  const { t, i18n } = useTranslation();
  const isMobile = useIsMobile();
  const isCompact = useMediaQuery('(max-width: 1199px)');
  const locale = i18n.language;
  // 同时记住触发按钮的矩形，桌面端菜单要贴着这一行的「⋯」弹出。
  const [actionTarget, setActionTarget] = useState<{
    user: AdminUser;
    anchor: DOMRect;
  } | null>(null);

  // 平板与窄桌面也不横向挤压 7 列表格：同一份数据、同一组回调，改为单卡列表。
  if (isMobile || isCompact) {
    return (
      <UserMobileList
        users={users}
        selectedIds={selectedIds}
        sortField={sortField}
        sortDir={sortDir}
        onSort={onSort}
        onToggleSelect={onToggleSelect}
        onToggleSelectAll={onToggleSelectAll}
        onEditRole={onEditRole}
        onToggleStatus={onToggleStatus}
        onResetPassword={onResetPassword}
        onView={onView}
        onDelete={onDelete}
      />
    );
  }

  const allSelected =
    users.length > 0 && users.every((user) => selectedIds.has(user.userId));
  const someSelected = users.some((user) => selectedIds.has(user.userId));

  // 列宽用百分比满铺：固定像素宽度会让浏览器把剩余空间按比例二次摊薄，
  // 结果“操作”列被撑到 140px 而 32px 按钮居中留白，角色/状态列反而过窄。
  const columns: DataTableColumn[] = [
    {
      key: 'select',
      header: (
        <Checkbox
          checked={allSelected}
          indeterminate={!allSelected && someSelected}
          onChange={(event) => onToggleSelectAll(event.target.checked)}
          aria-label={t('admin.users.selectAll')}
        />
      ),
      width: '6%',
      center: true,
    },
    {
      key: 'user',
      header: t('admin.users.user'),
      width: '36%',
    },
    {
      key: 'role',
      header: t('admin.users.role'),
      width: '11%',
    },
    {
      key: 'status',
      header: t('admin.users.status'),
      width: '11%',
    },
    {
      key: 'lastActive',
      header: t('admin.users.lastActive'),
      width: '13%',
      sortable: true,
    },
    {
      key: 'createdAt',
      header: t('admin.users.createdAt'),
      width: '13%',
      sortable: true,
    },
    {
      key: 'actions',
      header: t('admin.users.actions'),
      width: '10%',
      align: 'right',
    },
  ];

  const renderCell = (
    user: AdminUser,
    col: DataTableColumn,
  ): React.ReactNode => {
    switch (col.key) {
      case 'select':
        return (
          <CellCenter>
            <Checkbox
              checked={selectedIds.has(user.userId)}
              onChange={(event) =>
                onToggleSelect(user.userId, event.target.checked)
              }
              aria-label={t('admin.users.selectUser', { name: user.email })}
            />
          </CellCenter>
        );
      case 'user': {
        const identity = getUserDisplayIdentity(user.name, user.email);
        return (
          <div className="flex min-w-0 items-center gap-3 pr-3">
            <Avatar
              size={32}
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
            <div className="min-w-0" title={user.email}>
              <div
                className={`truncate text-[13.5px] font-medium text-[var(--color-text-primary)] ${
                  identity.derived ? 'font-mono text-[12.5px]' : ''
                }`}
              >
                {identity.primary}
              </div>
              <div className="truncate font-mono text-[11.5px] text-[var(--color-text-muted)]">
                {identity.secondary}
              </div>
            </div>
          </div>
        );
      }
      case 'role':
        return <RoleBadge role={user.role} />;
      case 'status':
        return <UserStatusPill isActive={user.isActive} />;
      case 'lastActive':
        return user.lastActiveAt ? (
          <span
            className="font-mono text-[12px] text-[var(--color-text-secondary)]"
            title={formatUserTimestamp(user.lastActiveAt, locale)}
          >
            {formatUserActivity(user.lastActiveAt, locale)}
          </span>
        ) : (
          <span className="text-[12px] text-[var(--color-text-muted)]">
            {t('admin.users.neverActive')}
          </span>
        );
      case 'createdAt':
        return (
          <span className="font-mono text-[12px] text-[var(--color-text-secondary)]">
            {formatUserDate(user.createdAt, locale)}
          </span>
        );
      case 'actions':
        return (
          <div className="flex justify-end">
            <UiButton
              type="button"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-[var(--color-border)] bg-transparent text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-primary)]"
              aria-label={t('admin.users.moreActions')}
              onClick={(event) =>
                setActionTarget({
                  user,
                  anchor: event.currentTarget.getBoundingClientRect(),
                })
              }
            >
              <MoreHorizontal size={15} />
            </UiButton>
          </div>
        );
      default:
        return null;
    }
  };

  return (
    <>
      <DataTable<AdminUser>
        rows={users}
        columns={columns}
        rowKey={(user) => user.userId}
        renderCell={(row, col) => renderCell(row, col)}
        sortField={sortField}
        sortDir={sortDir}
        onSort={onSort}
        className="admin-users-table"
        minWidth="880px"
      />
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
    </>
  );
}
