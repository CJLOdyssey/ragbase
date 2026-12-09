/**
 * KnowledgeItems 领域徽标 —— 基于 shared/list 基础组件的薄适配器（DIP）。
 *
 * 领域映射（status → color/label/testid）保留在此处；
 * 视觉基础组件位于 shared/list/badges，使所有列表页共享统一样式。
 */
import {
  ActionButton as SharedActionButton,
  StatusPill as SharedStatusPill,
  type ActionButtonProps,
} from '../shared/list/badges';
import { STATUS_COLORS } from '../shared/statusColors';
import { useTranslation } from 'react-i18next';
import { extColorOf, type KnowledgeItemStatus } from './knowledgeItemUtils';

const STATUS_COLOR: Record<KnowledgeItemStatus, string> = {
  indexed: STATUS_COLORS.green,
  processing: STATUS_COLORS.amber,
  failed: STATUS_COLORS.red,
  pending: STATUS_COLORS.gray,
  noIndex: STATUS_COLORS.violet,
};

export function StatusPill({
  status,
  title,
}: {
  status: KnowledgeItemStatus;
  /** 失败原因 tooltip（仅 failed 态由调用方传入） */
  title?: string;
}) {
  const { t } = useTranslation();
  return (
    <SharedStatusPill
      label={t(`knowledgeItems.status.${status}`)}
      color={STATUS_COLOR[status]}
      testId={`status-${status}`}
      title={title}
    />
  );
}

export function ExtBadge({ ext }: { ext: string }) {
  const color = extColorOf(ext);
  return (
    <span
      className="inline-flex items-center justify-center h-7 w-7 rounded-[7px] text-[9px] font-bold uppercase font-mono shrink-0"
      style={{
        color,
        background: `color-mix(in_srgb, ${color} 12%, transparent)`,
        border: `1px solid color-mix(in_srgb, ${color} 24%, transparent)`,
      }}
    >
      {ext || '?'}
    </span>
  );
}

/** 按使用者已在使用的相同契约重新导出。 */
export function ActionButton(props: ActionButtonProps) {
  return <SharedActionButton {...props} />;
}
