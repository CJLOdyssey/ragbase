# components/common — 组件封装层

业务页面需要第三方（AntD）能力时，从这里进，不要直接 `import` 第三方包。
这条规则已经由 ESLint 强制（`eslint.config.js` 的 `no-restricted-imports`）。

## 三层分工

| 层 | 目录 | 职责 |
|---|---|---|
| 令牌层 | `src/styles/*.css` | `--color-*`、圆角、间距等视觉真源；AntD 通过 `App.tsx` 的 `ConfigProvider` 读同一套值 |
| 原语层 | `src/ui/*`、`src/components/shared/*` | 项目自有组件（按钮、输入、勾选框、筛选、弹窗、表格），业务页首选 |
| 封装层 | `src/components/common/*` | 第三方组件的项目统一入口 |

## 规则

1. 能用原语就不用 AntD：`FilterMenu` 能表达的筛选就用它，不要为了一口气换成 `AppSelect`——那会改变视觉与交互。
2. 必须用 AntD 时只允许一种写法：从本目录按组件取，不要 `import { Input } from 'antd'`。
3. 封装层只注入默认值，**原样透传所有属性**，不改写、不重排 DOM，保证迁移前后像素一致。
4. Tailwind 只作用在外层容器：`className="w-[180px]"` 可以；`className="!bg-red-500"` 不行。
5. 尺寸规范只写一次：控件高度、弹层最小宽度等集中在令牌或组件 CSS 里，页面不写死。

## 已提供的组件

| 组件 | 入口 | 实现 | 默认行为 / 备注 |
|---|---|---|---|
| `AppSelect` | `app_select.tsx` | antd `Select` | `popupMatchSelectWidth = true`（弹层跟随触发器宽度），其余透传 |
| `AppInput` / `AppTextArea` | `app_input.tsx` | antd `Input` / `Input.TextArea` | `invalid` → `status="error"`，与 `@/ui/input` 同名入参；`prefix` / `allowClear` / `size` 照旧可用 |
| `AppTag` | `app_tag.tsx` | antd `Tag` | `tone`（neutral/info/success/warning/danger）映射预设色；需要自定义外观时传 `style`/`className`，此时不要传 `tone` |

## 原语层里和 AntD 对应的等价物

| 控件 | 原语 | AntD 入口 | 怎么选 |
|---|---|---|---|
| 输入框 | `@/ui/input` | `AppInput` | 自研页面（Tailwind 排版）用原语；需要 `prefix`/`allowClear`/表单尺寸档时用 `AppInput` |
| 下拉 | `@/ui/select`（原生 `<select>`） | `AppSelect` | 静态、≤6 项、无搜索无多选 → 原生；需要搜索/多选/分组 → `AppSelect` |
| 勾选框 | `@/ui/checkbox` | 无 | 统一用原语，支持 `indeterminate` 与 `children` 文案 |
| 弹窗 | — | `shared/MobileModal` | 一律用它（桌面 dialog / 移动 sheet / fullscreen 三档），不要直接拿 `antd` 的 `Modal` |
| 表格 | `shared/list` `DataTable` | — | 内部已包 `antd` `Table` + `ConfigProvider` |
| 按钮 | `@/ui/button` | 无 | 项目内没有 antd `Button` |

## 仍允许直接用 AntD 的组件

`Table`、`DatePicker`、`Tabs`、`Dropdown`、`Tooltip`、`Avatar`、`InputNumber`、`ConfigProvider` —— 这些没有项目等价物，硬包一层只会增加噪声。ESLint 白名单同步维护在 `eslint.config.js`。

## 新增封装组件的流程

1. 确认原语层确实表达不了，再建封装；
2. 文件用 `lower_case_with_underscores` 命名；
3. 默认值写在这里，页面不重复写；
4. 补一个渲染 / 交互单测（参考 `__tests__/app_select.test.tsx`、`src/ui/__tests__/checkbox.test.tsx`）；
5. 迁移存量调用点单独提交，便于回滚时定位视觉差异。
