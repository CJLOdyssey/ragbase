/**
 * 测试用共享鉴权状态：setup.ts 的全局 AuthContext mock 从这里读值，
 * 需要在「已登录」下渲染整棵 App 树的用例（如 App.test.tsx）改这里即可。
 */
export const authState = {
  isAuthenticated: false,
  loading: false,
};
