---
paths:
  - frontend/src/**/*.{css,tsx}
---

# 样式与 Token 规范

本规范针对当前项目中被发现的 CSS 碎片化、硬编码颜色值、token 重复定义等问题制定。

---

## 1. 禁止散落的全局 CSS 文件

### 问题定义

当前 `frontend/src/styles/` 下存在 28 个独立 CSS 文件（如 `composer-paper.css`、`filter-menu.css`、`kb-avatar.css`、`page-header.css` 等），各自用裸 class 覆盖 Tailwind 的抽象层级，造成样式来源不透明、覆盖关系不可追踪。

### 禁止事项

- **禁止**新增全局 CSS 文件（如 `xxx-feature.css`）来定义组件样式。
- **禁止**在全局 CSS 中覆盖组件专用样式（`.sidebar-header { ... }` 等）。
- **禁止**用全局 CSS class 名与Tailwind utility class 混用，导致样式来源分裂。

### 正确做法

样式必须通过以下三种方式之一实现，按优先级排列：

1. **Tailwind utility classes**（默认选择）
   ```tsx
   // ✅ 组件内直接写 utility class
   <div className="flex items-center gap-2 rounded-lg bg-[var(--color-surface-card)]" />
   ```

2. **CSS Modules**（组件作用域隔离）
   ```css
   /* Button.module.css */
   .root { display: inline-flex; ... }
   ```
   ```tsx
   import styles from './Button.module.css'
   <button className={styles.root} />
   ```

3. **Design tokens**（颜色、圆角、间距等抽象值）
   - 必须通过 `var(--color-xxx)`、`var(--radius-xxx)` 引用
   - 禁止在组件代码中直接写 hex 值

### 存量文件处理路径

当前存在的全局 CSS 文件按以下优先级逐步消亡：
- 若样式可以被 Tailwind utility 等价替换 → 迁移到组件 className，删除 CSS 文件
- 若存在动画/复杂伪元素等 Tailwind 难以表达 → 迁移到组件同名 `.module.css`
- 每个 feature CSS 文件必须有明确的迁移计划和目标日期

---

## 2. 颜色必须引用 Token，严禁硬编码 Hex

### 禁止事项

- **禁止**在组件代码中直接写 hex 颜色值（如 `#4A90D9`、`#00C853`）。
- **禁止**在 JavaScript 中定义颜色常量数组（如 `ROLE_COLORS = ['#4A90D9', '#00C853', ...]`）。
- **禁止**在 Tailwind class 中使用 arbitrary hex（如 `bg-[#4A90D9]`）。

### 正确做法

所有颜色必须通过 design token 引用：

```typescript
// ❌ 反例：types/index.ts 中的硬编码颜色数组
const ROLE_COLORS = ['#4A90D9', '#00C853', '#FF6D00', ...]
function getColorForRole(role: string): string { ... }

// ✅ 正确做法：通过 CSS 变量（Tailwind class）
<div className="bg-[var(--color-accent)]" />

// ✅ 正确做法：JS 中通过 CSS 变量字符串
const roleColor = `var(--color-${roleTone})`
```

### Token 体系约定

颜色 token 唯一事实源是 `design/tokens.json`，通过 `npm run tokens:build` 生成 `generated/tokens.css`。

新增颜色规则：
1. 先去 `design/tokens.json` 中找最近似的已有档位
2. 若无，在 system 中新增一个档位（必须符合亮暗双主题）
3. 重新运行 `npm run tokens:build`，更新 `generated/tokens.css`
4. 组件中使用生成的 `var(--color-xxx)`

---

## 3. 禁止 Token 重复定义

### 禁止事项

- **禁止**在不同 CSS 文件中重复声明同一个 token（如 `--color-accent` 同时出现在 `tokens.css` 和 `tailwind-entry.css`）。
- **禁止**在 `@theme` 块中用静态 hex 覆盖生成 token 的值。

### 正确做法

Token 只在一个地方声明：生成的 `generated/tokens.css`。`tailwind-entry.css` 的 `@theme` 块只注册工具类命名（`--color-accent` 等），取值由 `:root` 块提供。

```css
/* ✅ tailwind-entry.css @theme 块只注册工具类 */
@theme {
  --color-accent: var(--color-accent);  /* 命名注册，取值由 generated/tokens.css 提供 */
}

/* ❌ 反例：在 @theme 中用 hex 覆盖生成值 */
@theme {
  --color-accent: #2b5fd9;  /* 覆盖了 generated/tokens.css 中的值 */
}
```

---

## 4. 间距、圆角、字号必须引用 Token

### 禁止事项

- **禁止**在组件中写死 px 数值（如 `padding: 16px`，`border-radius: 8px`，`font-size: 14px`）。

### 正确做法

```css
/* ✅ 使用间距 token */
padding: var(--sp-4);    /* 16px */
gap: var(--sp-2);        /* 8px */

/* ✅ 使用圆角 token */
border-radius: var(--radius-btn);   /* 8px */
border-radius: var(--radius-card);   /* 12px */

/* ✅ 使用字号 token（Tailwind text-sm / text-base 等均已映射到 token） */
font-size: var(--text-sm);  /* 14px with --fs-scale support */
```

Tailwind class `text-sm`、`px-4`、`rounded-lg` 等均已在 token 体系中注册，可以直接使用。

---

## 5. 动画/过渡必须引用 Tokencurve

### 禁止事项

- **禁止**在组件中硬写 `transition: all 0.3s ease`。
- **禁止**在 CSS 中写死 cubic-bezier 值。

### 正确做法

```css
/* ✅ 使用已注册的动效 token */
transition: transform var(--duration-200) var(--ease-out-quint);

/* ✅ Tailwind 内置 transition 工具类 */
className="transition-colors duration-150 ease-out-quint"
```

动效 token 已在 `tailwind-entry.css` 中注册（`--ease-out-quint`、`--ease-spring` 等），直接引用。

---

## 6. 暗色模式必须走 Token翻转，禁止手写媒体查询

### 禁止事项

- **禁止**使用 `@media (prefers-color-scheme: dark)` 手写暗色样式。
- **禁止**在组件 JS 中判断暗色模式后返回不同颜色值。

### 正确做法

暗色/亮色切换由 CSS 变量在 `:root` 和 `:root:not(.dark)` 两块中分别赋值，组件永远只写 `var(--color-xxx)`：

```css
/* ✅ generated/tokens.css */
:root { color-scheme: dark; --color-bg: var(--ref-neutral-5); ... }
:root:not(.dark) { color-scheme: light; --color-bg: var(--ref-neutral-96); ... }
```

组件代码无需任何暗色判断逻辑。

## 存量豁免清单

「§1 禁止新增全局 CSS 文件」条款的存量豁免(豁免清单单一事实源，ui.md 只引用本节不重复列)：

- `frontend/src/components/settings/model-center/model-center.css` —— 模型中心共享布局类(`rb-view` / `rb-cols` / `rb-row` / `rb-toolbar` 等)，被模型/用量/API 密钥三页复用，拆分成本高于收益
- 已登记的共享布局类随上述文件豁免：凡被 2 个以上页面复用的类，随该文件一同豁免

新增豁免 MUST 在本段登记，注明原因与登记日期；NEVER 新增豁免仅在代码注释里说明。
