import { Select } from 'antd';
import type { SelectProps } from 'antd';
import type { ComponentProps } from 'react';

/**
 * AntD Select 的项目统一入口。
 *
 * 为什么要有这一层：
 * 1. 弹层宽度、尺寸这类默认值只在封装层写一次，页面不再各写一遍 `popupMatchSelectWidth`；
 * 2. 业务页面不直接 `import { Select } from 'antd'`，后续换实现或加全局配置只改这里；
 * 3. 属性全部原样透传，替换现有调用点时 DOM 与样式完全不变（像素基线 0 差异）。
 *
 * 使用约束（详见同目录 README.md）：
 * - 只有需要 AntD 能力时才用它，能用项目原语（`@/ui/*`、`shared/FilterMenu`）就不要引 AntD；
 * - Tailwind `className` 只控制外层容器宽度/间距，不要用 `!important` 覆盖组件内部外观。
 */
export type AppSelectProps<ValueType = unknown> = SelectProps<ValueType>;

export function AppSelect<ValueType = unknown>({
  popupMatchSelectWidth = true,
  ...rest
}: AppSelectProps<ValueType>) {
  return (
    <Select<ValueType> popupMatchSelectWidth={popupMatchSelectWidth} {...rest} />
  );
}

/** 供需要写 `ref` 的场景复用 AntD 原始类型。 */
export type AppSelectRef = ComponentProps<typeof Select>['ref'];

export default AppSelect;
