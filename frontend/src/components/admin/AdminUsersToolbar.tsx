import { Search, X } from '@/components/icons/modules';
import type { AdminUserRole, AdminUserStatus } from '@/data/admin_users';
import FilterMenu, { type FilterOption } from '@/components/shared/FilterMenu';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';
import { useTranslation } from 'react-i18next';

export type RoleFilter = 'all' | AdminUserRole;
export type StatusFilter = 'all' | AdminUserStatus;

export interface AdminUsersToolbarProps {
  search: string;
  roleFilter: RoleFilter;
  statusFilter: StatusFilter;
  /** 有任一筛选生效时，右端出现「清除筛选」；它不再受选中状态影响。 */
  filtersActive: boolean;
  onSearchChange: (value: string) => void;
  onRoleChange: (value: RoleFilter) => void;
  onStatusChange: (value: StatusFilter) => void;
  onClearFilters: () => void;
}

/**
 * 页头筛选区：搜索 + 角色 + 状态，右端常驻「清除筛选」。
 *
 * 清除筛选与输入控件同源、零距离，且不再和批量动作抢同一个槽位 ——
 * 筛选状态下勾选账号时，这里仍可一键清空条件。主操作由 PageHeader.actions 承担。
 */
export default function AdminUsersToolbar({
  search,
  roleFilter,
  statusFilter,
  filtersActive,
  onSearchChange,
  onRoleChange,
  onStatusChange,
  onClearFilters,
}: AdminUsersToolbarProps) {
  const { t } = useTranslation();
  const roleOptions: FilterOption[] = [
    { value: 'all', label: t('admin.users.allRoles') },
    { value: 'admin', label: t('admin.roles.admin') },
    { value: 'auditor', label: t('admin.roles.auditor') },
    { value: 'member', label: t('admin.roles.member') },
  ];
  const statusOptions: FilterOption[] = [
    { value: 'all', label: t('admin.users.allStatus') },
    { value: 'active', label: t('admin.users.active') },
    { value: 'inactive', label: t('admin.users.inactive') },
  ];

  return (
    <>
      <div className="relative w-full min-w-0 lg:w-[300px]">
        <Search
          size={15}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)]"
        />
        <UiInput
          type="search"
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder={t('admin.users.search')}
          aria-label={t('admin.users.search')}
          className="h-9 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-card)] pl-9 pr-3 text-[13px] text-[var(--color-text-primary)] outline-none transition-colors hover:border-[var(--color-border-strong)] placeholder:text-[var(--color-text-muted)] focus:border-[color-mix(in_srgb,var(--color-accent)_45%,transparent)] focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-accent)_10%,transparent)]"
        />
      </div>

      <div className="w-[calc(50%-4px)] lg:w-[128px]">
        <FilterMenu
          label={t('admin.users.filterRole')}
          showLabel={false}
          ariaLabel={t('admin.users.filterRole')}
          value={roleFilter}
          options={roleOptions}
          onChange={(value) => onRoleChange(value as RoleFilter)}
          fullWidth
        />
      </div>

      <div className="w-[calc(50%-4px)] lg:w-[136px]">
        <FilterMenu
          label={t('admin.users.filterStatus')}
          showLabel={false}
          ariaLabel={t('admin.users.filterStatus')}
          value={statusFilter}
          options={statusOptions}
          onChange={(value) => onStatusChange(value as StatusFilter)}
          fullWidth
        />
      </div>

      {filtersActive ? (
        <UiButton
          variant="ghost"
          size="sm"
          leadingIcon={<X size={14} />}
          onClick={onClearFilters}
          className="tap-target ml-auto shrink-0 sm:min-h-0 sm:min-w-0"
        >
          {t('admin.users.clearFilters')}
        </UiButton>
      ) : null}
    </>
  );
}
