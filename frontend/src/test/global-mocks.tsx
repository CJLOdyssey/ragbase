// 共享 mock 不在 eslint 放宽 any 的测试 glob（__tests__ / *.test.*）内；
// vitest 工厂替身的 children 与 globalThis 挂载参数签名无法与真实模块对齐，只能 any。
/* eslint-disable @typescript-eslint/no-explicit-any */
import { vi } from 'vitest';

// 测试环境全局变量
declare const __APP_VERSION__: string;
declare const __GIT_SHA__: string;
declare const __BUILD_TIME__: string;
if (typeof (globalThis as any).__APP_VERSION__ === 'undefined') {
  (globalThis as any).__APP_VERSION__ = 'test';
}
if (typeof (globalThis as any).__GIT_SHA__ === 'undefined') {
  (globalThis as any).__GIT_SHA__ = 'test-sha';
}
if (typeof (globalThis as any).__BUILD_TIME__ === 'undefined') {
  (globalThis as any).__BUILD_TIME__ = '2026-01-01T00:00:00.000Z';
}

// react-syntax-highlighter
vi.mock('react-syntax-highlighter', () => ({
  default: ({ children }: any) => children,
  Prism: ({ children }: any) => <>{children}</>,
  Light: ({ children }: any) => <>{children}</>,
}));
vi.mock('react-syntax-highlighter/dist/esm/styles/prism', () => ({}));

// @ant-design/icons
vi.mock('@ant-design/icons', () => {
  const MockIcon = () => null as any;
  return new Proxy(
    {},
    {
      get: () => MockIcon,
    },
  );
});

// @ant-design/cssinjs
vi.mock('@ant-design/cssinjs', () => ({
  StyleProvider: ({ children }: any) => children,
  createCache: () => ({}),
}));
