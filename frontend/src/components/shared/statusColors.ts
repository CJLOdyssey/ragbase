// 状态/分类徽标使用的集中式语义色 token。
// 替代散落在各页面中的临时内联 `rgba(...)` 字面量（DRY / 合成复用）。
// 表面色与文字色仍使用 CSS 变量（var(--color-*)）；这里只集中
// 管理语义状态色。

export const STATUS_COLORS = {
  green: '#10b981',
  red: '#ef4444',
  amber: '#f59e0b',
  blue: '#3b82f6',
  cyan: '#06b6d4',
  violet: '#8b5cf6',
  gray: '#8a8f98',
} as const;

export type StatusColorName = keyof typeof STATUS_COLORS;

/** 将十六进制颜色转换为带指定 alpha 的 rgba() 字符串。 */
export function withAlpha(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

const STATUS_COLOR_NAME: Record<string, StatusColorName> = {
  active: 'green',
  indexed: 'green',
  enabled: 'green',
  good: 'green',
  success: 'green',
  processing: 'amber',
  invited: 'amber',
  pending: 'amber',
  warn: 'amber',
  warning: 'amber',
  disabled: 'gray',
  inactive: 'gray',
  error: 'gray',
  failed: 'gray',
  archived: 'gray',
  draft: 'amber',
  empty: 'red',
  critical: 'red',
};

/** 将语义状态映射到其规范的状态颜色。 */
export function statusColor(status: string): string {
  return STATUS_COLORS[STATUS_COLOR_NAME[status] ?? 'gray'];
}
