/* eslint-disable @typescript-eslint/no-explicit-any */
import { vi } from 'vitest';

// 测试环境全局变量
declare const __APP_VERSION__: string;
if (typeof (globalThis as any).__APP_VERSION__ === 'undefined') {
  (globalThis as any).__APP_VERSION__ = 'test';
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
