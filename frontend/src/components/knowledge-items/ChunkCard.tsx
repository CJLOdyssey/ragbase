import { Pencil, Trash2 } from '@/components/icons/modules';
import { useTranslation } from 'react-i18next';
import type { KnowledgeItemChunk } from '../../api/client/knowledgeItems';
import UiButton from '@/ui/button';
import UiSwitch from '@/ui/switch';
import UiTextarea from '@/ui/textarea';
import { StatusPill } from '../shared/list/badges';
import { statusColor } from '../shared/statusColors';

export interface ChunkCardProps {
  chunk: KnowledgeItemChunk;
  /** 全局分块序号（0 基），卡片头显示 CHUNK #N+1。 */
  index: number;
  /** 开关操作进行中（防抖动，禁用所有行内操作）。 */
  togglePending?: boolean;
  /** 内联编辑态（分块预览弹窗使用；详情页走编辑弹窗时不传）。 */
  isEditing?: boolean;
  editValue?: string;
  onEditValueChange?: (value: string) => void;
  onEditSave?: () => void;
  onEditCancel?: () => void;
  onToggle?: (chunk: KnowledgeItemChunk, enabled: boolean) => void;
  /** 点击编辑图标（不传则隐藏该操作）。 */
  onEdit?: (chunk: KnowledgeItemChunk) => void;
  /** 点击删除图标（不传则隐藏该操作）。 */
  onDelete?: (chunk: KnowledgeItemChunk) => void;
  /** 点击卡片正文（详情页：打开编辑弹窗）。 */
  onOpen?: (chunk: KnowledgeItemChunk) => void;
  /** 覆盖右上角状态徽标（导入向导的数据预览用「预览」而非「已索引」）。 */
  statusOverride?: { label: string; color: string };
  className?: string;
  testId?: string;
}

/**
 * 公共分块卡片 —— 详情页与分块预览弹窗共用的单一视觉来源。
 *
 * 结构：头行（CHUNK #N / 手动标记 / 标签 / 状态徽标 / 开关 / 编辑 / 删除）
 *      + 正文（禁用分块虚线边 + 降透明度；编辑态切换为 textarea）。
 * 视觉走项目 token（--color-surface-raised / --color-border），无自建色值。
 */
export default function ChunkCard({
  chunk,
  index,
  togglePending = false,
  isEditing = false,
  editValue,
  onEditValueChange,
  onEditSave,
  onEditCancel,
  onToggle,
  onEdit,
  onDelete,
  onOpen,
  statusOverride,
  className = '',
  testId,
}: ChunkCardProps) {
  const { t } = useTranslation();
  const disabledByUser = chunk.enabled === false;
  // 正文字号 15 / 行高 27、段间距 14：与参考稿的等宽文本节拍一致。
  const paragraphs = chunk.text.split(/\n+/).filter((line) => line.trim() !== '');

  return (
    <div
      data-testid={testId ?? `chunk-${index}`}
      className={`group flex flex-col rounded-xl border bg-[var(--color-accent-container)] transition-colors ${
        disabledByUser
          ? 'border-dashed border-[var(--color-border)] opacity-60'
          : 'border-[var(--color-border)]'
      } ${onOpen && !isEditing ? 'hover:border-[var(--color-border-strong)]' : ''} ${className}`.trim()}
    >
      <div className="flex items-center gap-2 px-4 pb-[5px] pt-[11px]">
        <span className="font-mono text-[12px] font-semibold tracking-[1.2px] text-[var(--color-text-subtle)]">
          CHUNK
        </span>
        <span className="font-mono text-[13px] tracking-[0.4px] text-[var(--color-text-subtle)]">
          #{index + 1}
        </span>
        {chunk.metadata?.manual === true && (
          <span className="text-[13px] text-[var(--color-text-subtle)]">
            {t('knowledgeItems.chunks.manualTag')}
          </span>
        )}
        {chunk.tags.map((tag) => (
          <span
            key={tag}
            className="inline-flex h-[23px] items-center rounded-md bg-[var(--color-surface)] px-2.5 text-[13px] text-[var(--color-text-secondary)]"
          >
            {tag}
          </span>
        ))}
        <span className="flex-1" />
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
        {/* 行内操作：默认让位给内容，悬停/聚焦时浮现（移动端常驻） */}
        <div className="flex max-md:opacity-100 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
          {onToggle && (
            <UiSwitch
              size="sm"
              checked={disabledByUser !== true}
              disabled={!chunk.id || togglePending}
              onCheckedChange={(v) => onToggle(chunk, v)}
              aria-label={t('knowledgeItems.chunks.toggle')}
            />
          )}
          {onEdit && (
            <UiButton
              type="button"
              variant="unstyled"
              aria-label={t('knowledgeItems.chunks.edit')}
              title={t('knowledgeItems.chunks.edit')}
              disabled={!chunk.id}
              onClick={() => onEdit(chunk)}
              className="inline-flex h-7 w-7 items-center justify-center rounded text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-accent)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Pencil size={13} />
            </UiButton>
          )}
          {onDelete && (
            <UiButton
              type="button"
              variant="unstyled"
              aria-label={t('confirm.delete')}
              title={t('confirm.delete')}
              disabled={!chunk.id}
              onClick={() => onDelete(chunk)}
              className="inline-flex h-7 w-7 items-center justify-center rounded text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-danger)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trash2 size={13} />
            </UiButton>
          )}
        </div>
      </div>

      {isEditing ? (
        <div className="flex flex-col gap-2 px-[13px] pb-5 pt-1.5">
          <UiTextarea
            value={editValue ?? ''}
            onChange={(e) => onEditValueChange?.(e.target.value)}
            rows={4}
            className="w-full px-2.5 py-2 rounded-md text-sm bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-primary)] outline-none focus:border-[var(--color-accent)] resize-y font-mono leading-[1.6]"
          />
          <div className="flex justify-end gap-1.5">
            <UiButton
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => onEditCancel?.()}
            >
              {t('confirm.cancel')}
            </UiButton>
            <UiButton
              type="button"
              variant="primary"
              size="sm"
              disabled={!editValue?.trim()}
              onClick={() => onEditSave?.()}
            >
              {t('knowledgeItems.chunks.save')}
            </UiButton>
          </div>
        </div>
      ) : (
        <div
          className={`px-[13px] pb-5 pt-1.5 ${onOpen ? 'cursor-pointer text-left' : ''}`}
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
          {paragraphs.map((line, i) => (
            <p
              key={i}
              className="m-0 mb-3.5 whitespace-pre-wrap break-words font-mono text-[15px] leading-[27px] text-[var(--color-text-primary)] last:mb-0"
            >
              {line}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
