# RagBase 图标规范

四类图标各自有唯一出口，业务组件不再直接依赖图标库或手写 SVG。

## 1. 模块图标

- 目录：`components/icons/modules`
- 来源：`lucide-react`，由 `modules/index.ts` 显式统一导出。
- 业务组件禁止直接 `import ... from 'lucide-react'`；ESLint 已限制。
- 尺寸使用 `ModuleIcon` 的档位：
  - `nav`：20px，侧边导航/顶栏主入口
  - `button`：18px，主要操作按钮
  - `action`：16px，表格行操作、普通按钮
  - `inline`：14px，输入框前缀、密集工具条
- 线性图标默认 `strokeWidth=1.5`，装饰性图标默认 `aria-hidden="true"`。
- 新增图标时先在 `modules/index.ts` 增加显式导出，再在业务中使用。

```tsx
import { ModuleIcon, Search } from '@/components/icons/modules';

<ModuleIcon icon={Search} size="action" />
```

## 2. 模型图标

- 目录：`components/icons/model`
- 统一组件：`ProviderIcon`，旧代码中的 `BrandMark` 是它的兼容别名。
- **多色品牌**：使用 `@lobehub/icons` 的 `Color` 组件，保留品牌内部 `fill`，禁止在外层给图标设置 `fill: currentColor`。
- **天然单色品牌**：OpenAI、Moonshot 使用 `Mono`，允许跟随主题文字色。
- **本地品牌**：华为、小米 MiMo 使用 `brands/*.svg`，通过外层 `color` 指定品牌色。
- **兜底**：未知/自定义供应商统一使用 Lucide `Box`，不再混用其它图形。
- 尺寸：模型列表/下拉 18px，供应商选择主字段 20px；外层 `.v6-mark` 只负责槽位。

> 历史问题根因：模型中心曾统一引入 Lobe `Mono`，同时 CSS 设置了 `fill: currentColor`，导致 DeepSeek 等彩色 Logo 被压成单色。不要恢复这两条规则。
>
> 本项目当前没有 SVGR 管线；未来若引入 `vite-plugin-svgr`，`model/**` 必须关闭
> `replaceAttrValues`/`removeFill` 等把品牌色替换成 `currentColor` 的规则。品牌 SVG
> 只能通过 Color 组件或本地 `?raw` 资源进入页面，不能走 Mono 转换。

## 3. 文件图标

- 目录：`components/icons/file`
- 唯一映射：`fileIconMap`，键为 `attachmentMeta` 的 `IconKey`。
- 业务组件只传文件类型键，不在页面里散写扩展名 `if/else`。
- 默认 18px、`strokeWidth=1.5`；卡片内小图标可用 14px。

## 4. Logo 图标

- 目录：`components/icons/logo/AppLogo.tsx`
- 产品品牌资产，仅用于侧边栏、首页、登录页等品牌位置。
- 不放进按钮、表格单元格做装饰，不通过 `currentColor` 改色。
- `components/shared/BrandLogo.tsx` 仅保留旧路径兼容转发。

## 自检

- 业务代码无直接 `lucide-react` 导入（`modules` 内部除外）。
- 模型列表能看到品牌原色；OpenAI/Moonshot 保持单色；自定义显示立方体。
- 文件图标都走 `fileIconMap`。
- Logo 只在品牌位置出现。
