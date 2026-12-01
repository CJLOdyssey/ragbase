/**
 * Prompts 领域徽标 —— 基于 shared/list 基础组件的薄适配器（DIP）。
 * 领域映射（status → label/color）保留在此处；视觉来自
 * 共享基线（assets 页面的 capsule 样式）。
 */
import {
  MonoBadge as SharedMonoBadge,
  StatusPill as SharedStatusPill,
  Tag as SharedTag,
} from '../shared/list/badges';
import { useTranslation } from 'react-i18next';

const STATUS_COLORS: Record<string, string> = {
  enabled: '--color-success',
  draft: '--color-warning',
};

export function StatusBadge({ status }: { status: string }) {
  const { t } = useTranslation();
  const colorVar = STATUS_COLORS[status] ?? '--color-warning';
  const isEnabled = !!STATUS_COLORS[status];
  return (
    <SharedStatusPill
      label={isEnabled ? t('prompts.statusEnabled') : t('prompts.statusDraft')}
      // CSS var() 在基础层的 color-mix 中可以正常组合。
      color={`var(${colorVar})`}
    />
  );
}

export function MonoBadge({ children }: { children: React.ReactNode }) {
  return <SharedMonoBadge>{children}</SharedMonoBadge>;
}

export function Tag({ children }: { children: React.ReactNode }) {
  return <SharedTag>{children}</SharedTag>;
}
