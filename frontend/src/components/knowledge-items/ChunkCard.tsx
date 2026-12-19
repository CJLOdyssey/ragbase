import { Trash2 } from '@/components/icons/modules';
import { useTranslation } from 'react-i18next';
import type { KnowledgeItemChunk } from '../../api/client/knowledgeItems';
import UiButton from '@/ui/button';
import MarkdownText from '../shared/MarkdownText';
import { StatusPill } from '../shared/list/badges';
import { statusColor } from '../shared/statusColors';

export interface ChunkCardProps {
  chunk: KnowledgeItemChunk;
  /** 全局分块序号（0 基）；悬停时显示 #N ID。 */
  index: number;
  /** 点击卡片正文（与 FastGPT 一致：点击分块打开编辑弹窗）。 */
  onOpen?: (chunk: KnowledgeItemChunk) => void;
  /** 悬停时右下角删除按钮（未传则不显示）。 */
  onDelete?: (chunk: KnowledgeItemChunk) => void;
  /** 覆盖右上角状态徽标（导入向导数据预览用「预览」）。 */
  statusOverride?: { label: string; color: string };
  className?: string;
  testId?: string;
}

/**
 * 分块卡片 —— 对齐 FastGPT DataCard 的分块展示：
 * - 常态只展示正文与右上角状态，不常驻「CHUNK #N」等冗余标签；
 * - 悬停才显示左上角 `#N ID:...` 与右下角字符数/删除；
 * - 点击正文打开编辑弹窗，不提供额外的开关、编辑图标或标签堆叠。
 */
export default function ChunkCard({
  chunk,
  index,
  onOpen,
  onDelete,
  statusOverride,
  className = '',
  testId,
}: ChunkCardProps) {
  const { t } = useTranslation();
  const disabledByUser = chunk.enabled === false;
  const textLength = chunk.text?.length ?? 0;

  return (
    <div
      data-testid={testId ?? `chunk-${index}`}
      className={`group flex flex-col rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] transition-colors hover:border-[var(--color-border-strong)] ${className}`.trim()}
    >
      <div className="flex items-start justify-between gap-2 px-4 pt-3">
        <span className="min-w-0 truncate font-mono text-xs text-[var(--color-text-subtle)] opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 max-md:opacity-100">
          #{index + 1}
          {chunk.id ? ` ID:${chunk.id}` : ''}
        </span>
        <StatusPill
          label={
            statusOverride
              ? statusOverride.label
              : disabledByUser
                ? t('knowledgeItems.detail.chunkDisabled')
                : t('knowledgeItems.detail.chunkIndexed')
          }
          color={
            statusOverride
              ? statusOverride.color
              : statusColor(disabledByUser ? 'disabled' : 'indexed')
          }
        />
      </div>

      <div
        className={`px-4 pb-3 pt-1.5 ${onOpen ? 'cursor-pointer text-left' : ''}`}
        onClick={onOpen ? () => onOpen(chunk) : undefined}
        role={onOpen ? 'button' : undefined}
        tabIndex={onOpen ? 0 : undefined}
        onKeyDown={
          onOpen
            ? (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onOpen(chunk);
                }
              }
            : undefined
        }
        aria-label={onOpen ? t('knowledgeItems.detail.openChunkEditor') : undefined}
      >
        <MarkdownText
          source={chunk.text}
          className="text-[15px] leading-[27px]"
          testId={`chunk-markdown-${index}`}
        />
      </div>

      <div className="flex items-center justify-end gap-2 px-4 pb-3 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 max-md:opacity-100">
        <span className="font-mono text-xs text-[var(--color-text-subtle)]">
          {t('knowledgeItems.detail.chars', {
            count: textLength,
            defaultValue: '{{count}} 字符',
          })}
        </span>
        {onDelete ? (
          <UiButton
            type="button"
            variant="unstyled"
            aria-label={t('confirm.delete')}
            title={t('confirm.delete')}
            disabled={!chunk.id}
            onClick={(event) => {
              event.stopPropagation();
              onDelete(chunk);
            }}
            className="inline-flex h-7 w-7 items-center justify-center rounded text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-danger)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash2 size={13} />
          </UiButton>
        ) : null}
      </div>
    </div>
  );
}
