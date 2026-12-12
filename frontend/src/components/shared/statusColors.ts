// 状态/分类徽标使用的集中式语义色 token。
// 替代散落在各页面中的临时内联 `rgba(...)` 字面量（DRY / 合成复用）。
// 表面色与文字色仍使用 CSS 变量（var(--color-*)）；这里只集中
// 管理语义状态色。
//
// 语义三色（green/red/amber）已改为引用令牌角色，随亮暗主题翻转 ——
// 旧版写死 #10b981 / #ef4444 / #f59e0b，只对暗色达标，亮色主题下
// 徽标文字最低掉到 1.96:1（见 design/tokens.json 的 semanticStops 与断言矩阵）。
//
// NOTE：cyan / violet 属于"分类色"而非"状态色"，暂保留硬编码原值，
// 不要再往语义角色里硬塞 —— 它们需要一套独立的 categorical 色阶（亮暗两档），
// 而当前 tokens.json 只有语义色分支。（TODO 格式要求 issue 号，待立项后转 TODO）

export const STATUS_COLORS = {
  green: 'var(--color-success)',
  red: 'var(--color-danger)',
  amber: 'var(--color-warning)',
  blue: 'var(--color-accent)',
  cyan: '#06b6d4',
  violet: '#8b5cf6',
  gray: 'var(--color-text-muted)',
} as const;

export type StatusColorName = keyof typeof STATUS_COLORS;

/**
 * 给颜色加 alpha。
 *
 * 入参可能是 hex（历史分类色），也可能是 CSS 变量（语义角色）——
 * 后者无法在 JS 里拼 8 位 hex，改用 color-mix；12% 叠在表面上与
 * rgba(…, 12%) 视觉等价，且会跟随主题重新计算。
 */
export function withAlpha(color: string, alpha: number): string {
  if (color.trim().startsWith('var(')) {
    return `color-mix(in srgb, ${color} ${Math.round(alpha * 100)}%, transparent)`;
  }
  const h = color.replace('#', '');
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
  archived: 'gray',
  draft: 'amber',
  // 失败/错误必须是红：旧版映射到 gray，与 KnowledgeItemBadges 的
  // failed → red 冲突，同一状态会在不同页面读成两种语义。
  error: 'red',
  failed: 'red',
  critical: 'red',
  empty: 'red',
};

/** 将语义状态映射到其规范的状态颜色。 */
export function statusColor(status: string): string {
  return STATUS_COLORS[STATUS_COLOR_NAME[status] ?? 'gray'];
}
