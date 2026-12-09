import { useTranslation } from 'react-i18next';

export interface AdminUsersListHeaderProps {
  /** 已算好的计数文案（全量 / 筛选后）。 */
  summary: string;
}

/**
 * 列表卡片头：只回答「这是什么列表 / 有多少条」。
 *
 * 批量动作在浮动批量条中表达，选中态由复选框与批量条呈现；
 * 列表头始终保持稳定的中性外观，不占用状态提示。
 */
export default function AdminUsersListHeader({
  summary,
}: AdminUsersListHeaderProps) {
  const { t } = useTranslation();

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-[var(--color-border-subtle)] px-4 py-2.5 sm:px-5">
      <div className="min-w-0">
        <h2 className="m-0 text-[14px] font-semibold text-[var(--color-text-primary)]">
          {t('admin.users.tableTitle')}
        </h2>
        <p className="m-0 mt-0.5 text-[12px] text-[var(--color-text-muted)]">
          {summary}
        </p>
      </div>
    </div>
  );
}
