import { STATUS_COLORS } from '../shared/statusColors';
import {
  Power,
  Shield,
  ShieldCheck,
  User as UserIcon,
  Users,
} from '@/components/icons/modules';
import type { AdminUserStats } from '@/data/admin_users';
import { useTranslation } from 'react-i18next';

export interface UserStatCardsProps {
  /** 服务端全量聚合；undefined 表示尚未加载。 */
  stats?: AdminUserStats;
}

function ratio(part: number | undefined, total: number | undefined) {
  if (!total || part === undefined) return '—';
  return `${Math.round((part / total) * 100)}%`;
}

function metricValue(
  stats: AdminUserStats | undefined,
  key: keyof AdminUserStats,
): number | string {
  return stats ? stats[key] : '—';
}

function metricRatio(
  stats: AdminUserStats | undefined,
  key: keyof AdminUserStats,
): string {
  return stats ? ratio(stats[key], stats.total) : '—';
}

function StatIcon({ icon, color }: { icon: React.ReactNode; color: string }) {
  return (
    <div
      className="flex h-[28px] w-[28px] shrink-0 items-center justify-center rounded-md border"
      style={{
        color,
        background: `color-mix(in srgb, ${color} 12%, transparent)`,
        borderColor: `color-mix(in srgb, ${color} 22%, transparent)`,
      }}
    >
      {icon}
    </div>
  );
}

/**
 * 轻量 KPI 指标卡：图标与标签在上，数值与占比在下。
 *
 * 这是企业后台常见的统计呈现方式：卡片之间用细边框和留白分隔，
 * 不加阴影、不做重装饰，既保证大数字可扫读，又不压过下方用户列表。
 */
function StatCell({
  icon,
  color,
  label,
  hint,
  value,
  featured = false,
  testId,
}: {
  icon: React.ReactNode;
  color: string;
  label: string;
  hint: string;
  value: number | string;
  featured?: boolean;
  testId: string;
}) {
  return (
    <div
      data-testid={testId}
      className="flex min-h-[92px] min-w-0 flex-col justify-between gap-3 rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-card)] px-4 py-3.5"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <StatIcon icon={icon} color={color} />
        <span className="truncate text-[13px] leading-5 text-[var(--color-text-secondary)]">
          {label}
        </span>
      </div>

      <div className="flex min-w-0 items-baseline gap-2">
        <span
          className={`font-bold leading-none tracking-[-0.02em] tabular-nums text-[var(--color-text-primary)] ${
            featured ? 'text-[26px]' : 'text-[24px]'
          }`}
        >
          {value}
        </span>
        <span className="min-w-0 truncate text-[12.5px] leading-none tabular-nums text-[var(--color-text-muted)]">
          {hint}
        </span>
      </div>
    </div>
  );
}

export default function UserStatCards({ stats }: UserStatCardsProps) {
  const { t } = useTranslation();

  return (
    <section className="py-3 sm:py-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatCell
          featured
          testId="stat-total"
          icon={<Users size={14} />}
          color="var(--color-text-secondary)"
          value={metricValue(stats, 'total')}
          label={t('admin.stats.total')}
          hint={t('admin.users.activeRate', {
            active: metricValue(stats, 'active'),
            rate: metricRatio(stats, 'active'),
          })}
        />
        <StatCell
          testId="stat-admin"
          icon={<ShieldCheck size={14} />}
          color={STATUS_COLORS.violet}
          value={metricValue(stats, 'admin')}
          label={t('admin.stats.admins')}
          hint={metricRatio(stats, 'admin')}
        />
        <StatCell
          testId="stat-auditor"
          icon={<Shield size={14} />}
          color={STATUS_COLORS.amber}
          value={metricValue(stats, 'auditor')}
          label={t('admin.stats.auditors')}
          hint={metricRatio(stats, 'auditor')}
        />
        <StatCell
          testId="stat-member"
          icon={<UserIcon size={14} />}
          color={STATUS_COLORS.blue}
          value={metricValue(stats, 'member')}
          label={t('admin.stats.members')}
          hint={metricRatio(stats, 'member')}
        />
        <StatCell
          testId="stat-inactive"
          icon={<Power size={14} />}
          color={STATUS_COLORS.gray}
          value={metricValue(stats, 'inactive')}
          label={t('admin.stats.inactive')}
          hint={metricRatio(stats, 'inactive')}
        />
      </div>
    </section>
  );
}
