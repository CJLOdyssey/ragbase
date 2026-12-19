// antd ConfigProvider 令牌 —— 已改为 re-export，不再手写色值。
//
// 唯一事实源：design/tokens.json
// 生成物：src/theme/palette.generated.ts + src/styles/generated/tokens.css
// 改色流程：改 tokens.json → npm run tokens:build → 两张表永远同源。
//
// 唯一来源：令牌从 tokens.css 的 CSS 变量读取；
// 一旦漏改，antd 弹窗底色就会和 bg-surface 不一致，且极难排查。
// 生成后该风险消除，tokens:check 会在 CI 里比对两处并拦截漂移。
//
// 仍不能在渲染期用 getCssVar 读 DOM 取色：.dark class 在 effect 中翻转，
// 渲染期读到的是上一次主题的值（竞态）。故保留编译期常量。
export type { ThemeMode, ThemePalette } from './palette.generated';
export { palette } from './palette.generated';
