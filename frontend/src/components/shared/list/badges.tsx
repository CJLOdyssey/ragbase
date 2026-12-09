/**
 * 共享列表徽标 —— 列表/表格/网格视觉效果的单一数据源。
 *
 * 样式基线：KnowledgeItemsPage（capsule pills、27px 图标按钮）。
 * SRP：每个徽标渲染一种视觉基础组件；领域映射（哪种状态用哪种颜色）
 * 保留在调用方的功能层（DIP）。
 */
import type { ReactNode } from 'react';
import IconButton from '@/ui/icon_button';

export interface StatusPillProps {
  label: string;
  /** CSS 颜色值（例如 var(--color-x) 或 #hex） */
  color: string;
  /** 可选的前导点（admin 变体） */
  dot?: boolean;
  testId?: string;
  /** 可选的原生提示（例如 "failed" pill 上的失败原因） */
  title?: string;
}

export function StatusPill({
  label,
  color,
  dot,
  testId,
  title,
}: StatusPillProps) {
  return (
    <span
      data-testid={testId}
      title={title}
      className="inline-flex items-center gap-1.5 justify-center h-7 px-2.5 rounded-full text-[11px] font-medium leading-none whitespace-nowrap"
      style={{
        color,
        background: `color-mix(in_srgb, ${color} 14%, transparent)`,
        border: `1px solid color-mix(in_srgb, ${color} 30%, transparent)`,
      }}
    >
      {dot && (
        <span
          className="h-1.5 w-1.5 rounded-full"
          style={{ background: color }}
        />
      )}
      {label}
    </span>
  );
}

export interface MonoBadgeProps {
  children: ReactNode;
}

/** 用于版本/计数的等宽字体 chip。 */
export function MonoBadge({ children }: MonoBadgeProps) {
  return (
    <span className="inline-flex items-center h-5 px-1.5 rounded-md text-[10px] font-mono text-[var(--color-text-secondary)] bg-[var(--color-surface-hover)] border border-[var(--color-border-subtle)] whitespace-nowrap">
      {children}
    </span>
  );
}

export interface TagProps {
  children: ReactNode;
}

/** 小型分类/标签 chip。 */
export function Tag({ children }: TagProps) {
  return (
    <span className="inline-flex items-center h-5 px-2 rounded-full text-[10.5px] text-[var(--color-text-secondary)] bg-[color-mix(in_srgb,var(--color-accent)_8%,transparent)] border border-[color-mix(in_srgb,var(--color-accent)_20%,transparent)] whitespace-nowrap">
      {children}
    </span>
  );
}

export interface ActionButtonProps {
  title: string;
  /** 用于悬停着色的 CSS 变量名，例如 '--color-accent' */
  hoverVar: string;
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
  'data-testid'?: string;
}

/** 36px 方形图标按钮 —— 阻止行点击冒泡。 */
export function ActionButton({
  title,
  hoverVar,
  onClick,
  children,
  disabled,
  'data-testid': testId,
}: ActionButtonProps) {
  return (
    <IconButton
      title={title}
      aria-label={title}
      disabled={disabled}
      data-testid={testId}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className="h-9 w-9 rounded-md border bg-[var(--color-surface)] text-[var(--color-text-muted)] cursor-pointer inline-flex items-center justify-center transition-colors border-[var(--color-border)] hover:bg-[color-mix(in_srgb,var(--hover)_12%,transparent)] hover:text-[var(--hover)] hover:border-[color-mix(in_srgb,var(--hover)_30%,transparent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed"
      style={{ ['--hover' as string]: `var(${hoverVar})` }}
    >
      {children}
    </IconButton>
  );
}
