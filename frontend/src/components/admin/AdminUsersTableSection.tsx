import EmptyState from '../shared/EmptyState';
import LoadingState from '../shared/LoadingState';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  RefreshCw,
  UserPlus,
  Users,
  X,
} from '@/components/icons/modules';
import type { AdminUser, AdminUserStats } from '@/data/admin_users';
import UiButton from '@/ui/button';
import { useTranslation } from 'react-i18next';
import AdminUsersListHeader from './AdminUsersListHeader';
import UserStatCards from './UserStatCards';
import UserTable from './UserTable';

export interface AdminUsersTableSectionProps {
  isLoading: boolean;
  isError: boolean;
  users: AdminUser[];
  total: number;
  stats?: AdminUserStats;
  /** 读数带是否留在滚动区。≥1024px 时由页面提到页头下方常驻，这里传 false。 */
  showStats?: boolean;
  page: number;
  pageSize: number;
  selectedIds: Set<string>;
  sortField: 'createdAt' | 'lastActive';
  sortDir: 'asc' | 'desc';
  filtersActive: boolean;
  onInvite: () => void;
  onSort: (field: string) => void;
  onToggleSelect: (userId: string, checked: boolean) => void;
  onToggleSelectAll: (checked: boolean) => void;
  onPrev: () => void;
  onNext: () => void;
  onClearFilters: () => void;
  onRetry: () => void;
  onEditRole: (user: AdminUser) => void;
  onToggleStatus: (user: AdminUser) => void;
  onResetPassword: (user: AdminUser) => void;
  onView: (user: AdminUser) => void;
  onDelete: (user: AdminUser) => void;
}

/** 用户列表主体：读数带（窄屏）、统一列表卡片、分页。批量动作在页面级浮动条。 */
export default function AdminUsersTableSection({
  isLoading,
  isError,
  users,
  total,
  stats,
  showStats = true,
  page,
  pageSize,
  selectedIds,
  sortField,
  sortDir,
  filtersActive,
  onInvite,
  onSort,
  onToggleSelect,
  onToggleSelectAll,
  onPrev,
  onNext,
  onClearFilters,
  onRetry,
  onEditRole,
  onToggleStatus,
  onResetPassword,
  onView,
  onDelete,
}: AdminUsersTableSectionProps) {
  const { t } = useTranslation();
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  let body: React.ReactNode;
  // 表格本体按内容高度贴顶；空态、加载态与错误态保留居中占位，避免布局跳动。
  let bodyClassName = 'flex min-h-[300px] flex-col justify-center';
  if (isError) {
    body = (
      <EmptyState
        icon={<AlertCircle size={24} />}
        title={t('admin.users.loadFailed')}
        description={t('admin.users.loadFailedDesc')}
        action={
          <UiButton
            variant="secondary"
            size="sm"
            leadingIcon={<RefreshCw size={14} />}
            onClick={onRetry}
          >
            {t('common.retry')}
          </UiButton>
        }
        centered
      />
    );
  } else if (isLoading) {
    body = <LoadingState rows={5} />;
  } else if (users.length === 0) {
    body = filtersActive ? (
      <EmptyState
        icon={<Users size={24} />}
        title={t('admin.users.noMatch')}
        description={t('admin.users.noMatchDesc')}
        action={
          <UiButton
            variant="secondary"
            size="sm"
            leadingIcon={<X size={14} />}
            onClick={onClearFilters}
          >
            {t('admin.users.clearFilters')}
          </UiButton>
        }
        centered
      />
    ) : (
      <EmptyState
        icon={<Users size={24} />}
        title={t('admin.users.noUsers')}
        description={t('admin.users.noUsersDesc')}
        action={
          <UiButton
            variant="primary"
            size="sm"
            leadingIcon={<UserPlus size={14} />}
            onClick={onInvite}
          >
            {t('admin.users.invite')}
          </UiButton>
        }
        centered
      />
    );
  } else {
    bodyClassName = 'flex flex-col';
    body = (
      <UserTable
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

  return (
    <div className="flex flex-col gap-3">
      {showStats ? <UserStatCards stats={stats} /> : null}

      <section className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-card)] shadow-[var(--shadow-sm)]">
        <AdminUsersListHeader
          summary={
            filtersActive
              ? t('admin.users.filteredSummary', {
                  count: total,
                  total: stats?.total ?? total,
                })
              : t('admin.users.totalCount', { count: total })
          }
        />

        <div className={bodyClassName}>{body}</div>

        {!isLoading && !isError ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border-subtle)] px-4 py-2.5 sm:px-5">
            <span className="text-[12px] text-[var(--color-text-muted)]">
              {total === 0
                ? t('admin.users.totalCount', { count: 0 })
                : t('admin.users.showing', {
                    start: (page - 1) * pageSize + 1,
                    end: Math.min(page * pageSize, total),
                    total,
                  })}
            </span>

            {totalPages > 1 ? (
              <div className="flex items-center gap-2">
                <UiButton
                  variant="secondary"
                  size="sm"
                  disabled={page <= 1}
                  onClick={onPrev}
                  leadingIcon={<ArrowLeft size={14} />}
                >
                  {t('common.prev')}
                </UiButton>
                <span className="min-w-[72px] text-center font-mono text-[12px] text-[var(--color-text-muted)]">
                  {t('admin.users.pageSummary', {
                    page,
                    totalPages,
                  })}
                </span>
                <UiButton
                  variant="secondary"
                  size="sm"
                  disabled={page >= totalPages}
                  onClick={onNext}
                  trailingIcon={<ArrowRight size={14} />}
                >
                  {t('common.next')}
                </UiButton>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>
    </div>
  );
}
