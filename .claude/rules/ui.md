---
paths:
  - frontend/src/components/**
  - frontend/src/ui/**
  - frontend/src/styles/**
---

# UI 规范

## 样式来源

- NEVER 新增全局 feature CSS 文件(如 key_vault.css)——样式 MUST 走 Tailwind utility / CSS Modules / 组件内 className
- MUST 组件样式文件与组件同名同目录(`XxxPane.tsx` → `XxxPane.module.css`),CSS import 即生命：重写组件时 NEVER 丢失 `import './xxx.css'`
- MUST `.mc7-root` 前缀挂全局 reset 作用域(其 `*` 规则会吃掉无前缀样式)
- NEVER 自造不存在的共享类名(如 v6-toolbar-row)——MUST 先确认共享层类存在再使用

## 共享布局复用

- MUST 表格/工具栏复用共享布局类(`v6-view` / `v7-cols` / `v6-row` / `v7-search` 等，覆盖模型/用量/密钥三页)——页面只写独有增量样式
- 表头/单元格对齐差异 MUST 用作用域限定(如 `#credCols > span:nth-child(n)`)，NEVER 改共享类影响其他页

## Token 引用

- NEVER 硬编码颜色/间距 px——MUST 一律 `var(--color-*)` / `var(--sp-*)` / `var(--text-*)` / token
- NEVER `@media (prefers-color-scheme: dark)` 手写暗色——暗色由 token 翻转解决

## antd 入口

- MUST antd 基础控件走 `@/ui/*` 原子入口(Input/Tag/Checkbox/Modal 等)——eslint no-restricted-imports 已锁直连

> 存量豁免清单见 style-system.md §存量豁免清单(单一事实源)。

## 反例

- 页面里自造 `.my-table-row` 类名，而共享布局类 `v6-row` 已在——重复布局，其他页不生效；组件样式文件 `key_vault.css` 放全局而非同名同目录，违反 MUST「import 即生命」。
