# components/common — 组件封装层

业务页面需要第三方（AntD）能力时，从这里进，不要直接 `import` 第三方包。

## 三层分工

| 层 | 目录 | 职责 |
|---|---|---|
| 令牌层 | `src/styles/*.css` | `--color-*`、圆角、间距等视觉真源；AntD 通过 `App.tsx` 的 `ConfigProvider` 读同一套值 |
| 原语层 | `src/ui/*`、`src/components/shared/*` | 项目自有组件（按钮、输入、筛选、弹窗、表格），业务页首选 |
| 封装层 | `src/components/common/*` | 第三方组件的项目统一入口（当前：`AppSelect`） |

## 规则

1. 能用原语就不用 AntD：`FilterMenu` 能表达的筛选就用它，不要为了一口气换成 `AppSelect`——那会改变视觉与交互。
2. 必须用 AntD 时只允许一种写法：`import { AppSelect } from '@/components/common/app_select'`。
3. 封装层只注入默认值，**原样透传所有属性**，不改写、不重排 DOM，保证迁移前后像素一致。
4. Tailwind 只作用在外层容器：`className="w-[180px]"` 可以；`className="!bg-red-500"` 不行。
5. 尺寸规范只写一次：控件高度、弹层最小宽度等集中在令牌或组件 CSS 里，页面不写死。

## 已提供的组件

| 组件 | 替代 | 默认行为 |
|---|---|---|
| `AppSelect` | `antd` 的 `Select` | `popupMatchSelectWidth = true`（弹层跟随触发器宽度），其余属性透传 |

## 新增封装组件的流程

1. 确认原语层确实表达不了，再建封装；
2. 文件用 `lower_case_with_underscores` 命名；
3. 默认值写在这里，页面不重复写；
4. 补一个渲染 / 交互单测（参考 `__tests__/app_select.test.tsx`）；
5. 迁移存量调用点单独提交，便于回滚时定位视觉差异。
