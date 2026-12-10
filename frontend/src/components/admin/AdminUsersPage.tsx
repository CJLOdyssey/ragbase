import { useEffect, useState } from 'react';
import PageHeader from '../shared/PageHeader';
import PageShell from '../shared/PageShell';
import SidebarToggle from '../studio/SidebarToggle';
import { ApiError } from '@/api/client/errors';
import { Power, Trash2, UserPlus } from '@/components/icons/modules';
import {
  batchDeleteAdminUsers,
  createAdminUser,
  deleteAdminUser,
  getAdminUserStats,
  listAdminUsers,
  resetUserPassword,
  updateUserRole,
  updateUserStatus,
  type AdminUser,
  type AdminUserSortBy,
} from '@/data/admin_users';
import UiButton from '@/ui/button';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import AdminUsersBatchBar, { type BatchAction } from './AdminUsersBatchBar';
import AdminUsersDialogs, {
  type BatchActionId,
  type Credentials,
} from './AdminUsersDialogs';
import AdminUsersTableSection from './AdminUsersTableSection';
import AdminUsersToolbar, {
  type RoleFilter,
  type StatusFilter,
} from './AdminUsersToolbar';
import type { InviteRole } from './InviteUserModal';
import UserStatCards from './UserStatCards';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useToast } from '../../utils/useToast';

const PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 300;

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof ApiError && err.message ? err.message : fallback;
}

export default function AdminUsersPage() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortBy, setSortBy] = useState<AdminUserSortBy>('created_at');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [roleTarget, setRoleTarget] = useState<AdminUser | null>(null);
  const [statusTarget, setStatusTarget] = useState<AdminUser | null>(null);
  const [selectedUser, setSelectedUser] = useState<AdminUser | null>(null);
  const [resetPasswordUser, setResetPasswordUser] = useState<AdminUser | null>(
    null,
  );
  const [deleteUser, setDeleteUser] = useState<AdminUser | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [credentials, setCredentials] = useState<Credentials | null>(null);
  const [pendingBatch, setPendingBatch] = useState<BatchActionId | null>(null);
  const [batchRunning, setBatchRunning] = useState(false);

  // 输入即时回显，请求按 300ms 去抖，避免每敲一个字符就换一次列表。
  useEffect(() => {
    const timer = window.setTimeout(
      () => setSearch(searchInput.trim()),
      SEARCH_DEBOUNCE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  /** 列表与 KPI 同源失效：任何写操作后两者都必须刷新。 */
  const refreshUsers = () => {
    queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    queryClient.invalidateQueries({ queryKey: ['admin-users-stats'] });
  };

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: [
      'admin-users',
      page,
      search,
      roleFilter,
      statusFilter,
      sortBy,
      sortOrder,
    ],
    queryFn: () =>
      listAdminUsers({
        page,
        pageSize: PAGE_SIZE,
        search: search || undefined,
        role: roleFilter === 'all' ? undefined : roleFilter,
        status: statusFilter === 'all' ? undefined : statusFilter,
        sortBy,
        sortOrder,
      }),
    // 换页/筛选时保留旧内容，避免列表与 KPI 整块闪烁。
    placeholderData: keepPreviousData,
  });

  const { data: stats } = useQuery({
    queryKey: ['admin-users-stats'],
    queryFn: getAdminUserStats,
  });

  const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));

  const roleMutation = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: string }) =>
      updateUserRole(userId, role),
    onSuccess: () => {
      refreshUsers();
      setRoleTarget(null);
      toast(t('toast.saveSuccess'), 'success');
    },
    onError: (err) => toast(errorMessage(err, t('toast.error')), 'error'),
  });

  const statusMutation = useMutation({
    mutationFn: ({ userId, isActive }: { userId: string; isActive: boolean }) =>
      updateUserStatus(userId, isActive),
    onSuccess: () => {
      refreshUsers();
      setStatusTarget(null);
      toast(t('toast.saveSuccess'), 'success');
    },
    onError: (err) => toast(errorMessage(err, t('toast.error')), 'error'),
  });

  const createMutation = useMutation({
    mutationFn: createAdminUser,
    onSuccess: (result) => {
      refreshUsers();
      setInviteOpen(false);
      setCredentials({
        title: t('admin.credentials.createdTitle'),
        email: result.user.email,
        password: result.temporaryPassword,
      });
      toast(t('admin.toast.userCreated'), 'success');
    },
    onError: (err) => toast(errorMessage(err, t('toast.error')), 'error'),
  });

  const resetMutation = useMutation({
    mutationFn: (userId: string) => resetUserPassword(userId),
    onSuccess: (result) => {
      const target = resetPasswordUser;
      refreshUsers();
      setResetPasswordUser(null);
      if (target) {
        setCredentials({
          title: t('admin.credentials.resetTitle'),
          email: target.email,
          password: result.temporaryPassword,
        });
      }
      toast(t('admin.users.resetPasswordSuccess'), 'success');
    },
    onError: (err) => toast(errorMessage(err, t('toast.error')), 'error'),
  });

  const deleteMutation = useMutation({
    mutationFn: (userId: string) => deleteAdminUser(userId),
    onSuccess: () => {
      // 删除当前页最后一条时先退回上一页，避免页码越界后出现空白列表。
      if ((data?.users.length ?? 0) <= 1 && page > 1) {
        setPage(page - 1);
        setSelectedIds(new Set());
      }
      refreshUsers();
      setDeleteUser(null);
      toast(t('admin.toast.userDeleted'), 'success');
    },
    onError: (err) => toast(errorMessage(err, t('toast.error')), 'error'),
  });

  const resetPageState = () => {
    setSelectedIds(new Set());
    setPage(1);
  };

  const handleSort = (field: string) => {
    const mapped: Record<string, AdminUserSortBy> = {
      createdAt: 'created_at',
      lastActive: 'last_active',
    };
    const next = mapped[field];
    if (!next) return;
    if (sortBy === next) {
      setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(next);
      setSortOrder('desc');
    }
    resetPageState();
  };

  const handleSearchChange = (value: string) => {
    setSearchInput(value);
    resetPageState();
  };

  const handleRoleChange = (value: RoleFilter) => {
    setRoleFilter(value);
    resetPageState();
  };

  const handleStatusChange = (value: StatusFilter) => {
    setStatusFilter(value);
    resetPageState();
  };

  const handleClearFilters = () => {
    setSearchInput('');
    setSearch('');
    setRoleFilter('all');
    setStatusFilter('all');
    resetPageState();
  };

  const executeBatch = async () => {
    const action = pendingBatch;
    const ids = Array.from(selectedIds);
    setPendingBatch(null);
    if (!action || ids.length === 0) return;

    setBatchRunning(true);
    let success = 0;
    let failedIds: string[];
    let reason: string;

    if (action === 'disable') {
      const results = await Promise.allSettled(
        ids.map((id) => updateUserStatus(id, false)),
      );
      failedIds = results.flatMap((result, index) =>
        result.status === 'rejected' ? [ids[index]] : [],
      );
      success = ids.length - failedIds.length;
      const firstFailure = results.find(
        (result): result is PromiseRejectedResult =>
          result.status === 'rejected',
      );
      reason = firstFailure ? errorMessage(firstFailure.reason, '') : '';
    } else {
      try {
        const result = await batchDeleteAdminUsers(ids);
        success = result.deleted.length;
        failedIds = result.failed.map((item) => item.userId);
        reason = result.failed[0]?.message ?? '';
      } catch (err) {
        failedIds = ids;
        reason = errorMessage(err, t('toast.error'));
      }
    }

    setBatchRunning(false);
    refreshUsers();
    setSelectedIds(new Set(failedIds));

    const messageKey =
      action === 'delete'
        ? 'admin.users.batchDeleteDone'
        : 'admin.users.batchDone';
    const message = t(messageKey, { success, failed: failedIds.length });
    if (failedIds.length === 0) {
      toast(message, 'success');
    } else {
      toast(`${message}${reason ? `：${reason}` : ''}`, 'error');
    }
  };

  const handleInvite = (email: string, role: InviteRole, name?: string) => {
    createMutation.mutate({ email, role, name });
  };

  const filtersActive =
    Boolean(searchInput.trim()) ||
    roleFilter !== 'all' ||
    statusFilter !== 'all';

  // 读数带是全量聚合、不随筛选变化，宽屏提到筛选之上更符合「全景 → 筛选 → 明细」；
  // 窄屏页头已很高，仍留在滚动区，避免固定区吃掉首屏。
  const isWideViewport = useMediaQuery('(min-width: 1024px)');

  // 批量动作表：≥2 项时浮动条自动收成「批量操作」下拉；加动作不必改组件结构。
  const batchActions: BatchAction[] = [
    {
      id: 'disable',
      label: t('admin.users.batchDisable'),
      icon: <Power size={14} />,
      danger: true,
      onRun: () => setPendingBatch('disable'),
    },
    {
      id: 'delete',
      label: t('admin.users.batchDelete'),
      icon: <Trash2 size={14} />,
      danger: true,
      onRun: () => setPendingBatch('delete'),
    },
  ];

  return (
    <div className="relative h-full">
      <PageShell>
        <PageHeader
          variant="inline"
          className="admin-users-page-header"
          leading={<SidebarToggle />}
          title={t('admin.users.title')}
          description={t('admin.users.subtitle')}
          actions={
            <UiButton
              variant="primary"
              leadingIcon={<UserPlus size={15} />}
              onClick={() => setInviteOpen(true)}
              className="shrink-0"
            >
              {t('admin.users.invite')}
            </UiButton>
          }
          // ≥1024px：读数带插在标题与筛选之间，形成「全景 → 筛选 → 明细」；
          // 窄屏不占固定区，回落到滚动区首块。
          extra={isWideViewport ? <UserStatCards stats={stats} /> : undefined}
        >
          <AdminUsersToolbar
            search={searchInput}
            roleFilter={roleFilter}
            statusFilter={statusFilter}
            filtersActive={filtersActive}
            onSearchChange={handleSearchChange}
            onRoleChange={handleRoleChange}
            onStatusChange={handleStatusChange}
            onClearFilters={handleClearFilters}
          />
        </PageHeader>

        <div
          className={`page-content page-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-6 pt-3 sm:px-6 sm:py-6 lg:px-10${
            isWideViewport ? ' lg:pt-3' : ''
          }`}
        >
          <AdminUsersTableSection
            isLoading={isLoading}
            isError={isError}
            users={data?.users ?? []}
            total={data?.total ?? 0}
            stats={stats}
            showStats={!isWideViewport}
            page={page}
            pageSize={PAGE_SIZE}
            selectedIds={selectedIds}
            sortField={sortBy === 'last_active' ? 'lastActive' : 'createdAt'}
            sortDir={sortOrder}
            filtersActive={filtersActive}
            onInvite={() => setInviteOpen(true)}
            onSort={handleSort}
            onToggleSelect={(userId, checked) =>
              setSelectedIds((prev) => {
                const next = new Set(prev);
                if (checked) next.add(userId);
                else next.delete(userId);
                return next;
              })
            }
            onToggleSelectAll={(checked) =>
              setSelectedIds((prev) => {
                const next = new Set(prev);
                (data?.users ?? []).forEach((user) => {
                  if (checked) next.add(user.userId);
                  else next.delete(user.userId);
                });
                return next;
              })
            }
            onPrev={() => {
              setSelectedIds(new Set());
              setPage((current) => Math.max(1, current - 1));
            }}
            onNext={() => {
              setSelectedIds(new Set());
              setPage((current) => Math.min(totalPages, current + 1));
            }}
            onClearFilters={handleClearFilters}
            onRetry={() => void refetch()}
            onEditRole={(user) => setRoleTarget(user)}
            onToggleStatus={(user) => setStatusTarget(user)}
            onResetPassword={(user) => setResetPasswordUser(user)}
            onView={(user) => setSelectedUser(user)}
            onDelete={(user) => setDeleteUser(user)}
          />
          {selectedIds.size > 0 ? (
            <div aria-hidden className="h-[72px]" />
          ) : null}
        </div>
      </PageShell>

      <AdminUsersBatchBar
        selectedCount={selectedIds.size}
        busy={batchRunning}
        actions={batchActions}
        onClearSelection={() => setSelectedIds(new Set())}
      />

      <AdminUsersDialogs
        roleTarget={roleTarget}
        roleSubmitting={roleMutation.isPending}
        statusTarget={statusTarget}
        resetTarget={resetPasswordUser}
        deleteTarget={deleteUser}
        detailUser={selectedUser}
        inviteOpen={inviteOpen}
        inviteSubmitting={createMutation.isPending}
        credentials={credentials}
        batchAction={pendingBatch}
        batchCount={selectedIds.size}
        onCloseRole={() => setRoleTarget(null)}
        onConfirmRole={(role) =>
          roleTarget && roleMutation.mutate({ userId: roleTarget.userId, role })
        }
        onCloseStatus={() => setStatusTarget(null)}
        onConfirmStatus={() =>
          statusTarget &&
          statusMutation.mutate({
            userId: statusTarget.userId,
            isActive: !statusTarget.isActive,
          })
        }
        onCloseReset={() => setResetPasswordUser(null)}
        onConfirmReset={() =>
          resetPasswordUser && resetMutation.mutate(resetPasswordUser.userId)
        }
        onCloseDelete={() => setDeleteUser(null)}
        onConfirmDelete={() =>
          deleteUser && deleteMutation.mutate(deleteUser.userId)
        }
        onCloseDetail={() => setSelectedUser(null)}
        onCloseInvite={() => setInviteOpen(false)}
        onInvite={handleInvite}
        onCloseCredentials={() => setCredentials(null)}
        onCloseBatch={() => setPendingBatch(null)}
        onConfirmBatch={() => void executeBatch()}
      />
    </div>
  );
}
