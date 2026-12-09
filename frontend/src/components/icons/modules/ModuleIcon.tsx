import type { LucideIcon, LucideProps } from 'lucide-react';

/** 全局模块图标尺寸档位：导航 20 / 普通操作 16 / 主按钮 18。 */
export const MODULE_ICON_SIZE = {
  nav: 20,
  action: 16,
  button: 18,
  inline: 14,
} as const;

export type ModuleIconSize = keyof typeof MODULE_ICON_SIZE | number;

export interface ModuleIconProps
  extends Omit<LucideProps, 'ref' | 'size'> {
  icon: LucideIcon;
  size?: ModuleIconSize;
}

/**
 * 模块功能图标统一入口：默认线性 1.5 描边、装饰性图标默认 aria-hidden。
 * 品牌 Logo、文件类型图标不走这里，避免把多色品牌资源强制单色化。
 */
export function ModuleIcon({
  icon: Icon,
  size = 'action',
  strokeWidth = 1.5,
  'aria-hidden': ariaHidden = true,
  ...rest
}: ModuleIconProps) {
  const resolvedSize = typeof size === 'number' ? size : MODULE_ICON_SIZE[size];
  return (
    <Icon
      size={resolvedSize}
      strokeWidth={strokeWidth}
      aria-hidden={ariaHidden}
      {...rest}
    />
  );
}
