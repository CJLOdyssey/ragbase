import type { ComponentProps } from 'react';
import { Tag } from 'antd';

/**
 * AntD Tag 的统一入口。
 *
 * 项目里 Tag 有两种用途：
 *   1. 语义状态标签 —— 走 `tone`，由这里映射到 AntD 预设色，避免各页面自己挑颜色；
 *   2. 完全自定义外观 —— 用 `style` / `className` 覆盖（如检索日志的 pillStyle、
 *      模型中心的 .v6-status-tag），此时不要传 tone。
 *
 * 注意：质量监控与模型中心的样式依赖 `.ant-tag` 类名，替换实现时要同步这些 CSS。
 */

export type AppTagTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

const TONE_COLOR: Record<AppTagTone, string | undefined> = {
  neutral: undefined,
  info: 'blue',
  success: 'green',
  warning: 'orange',
  danger: 'red',
};

export interface AppTagProps extends ComponentProps<typeof Tag> {
  tone?: AppTagTone;
}

export function AppTag({ tone, color, ...rest }: AppTagProps) {
  const resolved = color ?? (tone ? TONE_COLOR[tone] : undefined);
  return <Tag {...rest} color={resolved} />;
}

export default AppTag;
