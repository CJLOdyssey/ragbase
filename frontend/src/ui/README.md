# UI 原子层组件目录

> 所有页面优先从 `@/ui` 引入控件；`components/` 只保留业务组合组件。
> 存量迁移通过 `Button` 的 `variant="unstyled"` 透明壳完成，视觉不回归。

## Button

- 入口：`@/ui/button` / `@/ui`
- 变体：`primary`、`secondary`、`ghost`、`danger`、`link`、`unstyled`
- 尺寸：`sm` 32px、`md` 36px、`lg` 44px
- 能力：`loading`、`iconOnly`、`leadingIcon`、`trailingIcon`、`fullWidth`
- 约束：图标按钮必须使用 `IconButton` 并传 `aria-label`

## IconButton

- 入口：`@/ui/icon_button`
- 固定 36×36；`aria-label` 为必填类型约束

## Input / Select / Textarea

- 入口：`@/ui/input`、`@/ui/select`、`@/ui/textarea`
- `uiSize` 控制 32/36/44px；`invalid` 输出 `aria-invalid`
- 不传 `uiSize` / `styled` 时为透明壳，兼容存量 className

## Field

- 入口：`@/ui/field`
- 统一 `label / required / help / error` 排版
- `error` 使用 `role="alert"`；`help` 输出说明文本

## Switch

- 入口：`@/ui/switch`
- `role="switch"`、`aria-checked`、focus-visible 焦点环
- 36×20（sm）/ 44×24（md）触达尺寸

## 治理

- `npm run ui:guard`：禁止新增原生 `button/input/select/textarea`、禁用主色、检查 CSS 与超大文件预算
- `npm run test:ui`：原子层单测
- `npm run test:visual`：检查五页 before/after 截图与 metrics 基线是否齐全
