/// <reference types="vitest/config" />
import { execSync } from 'child_process';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import path from 'path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { visualizer } from 'rollup-plugin-visualizer';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import csp from 'vite-plugin-csp';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const isDev = mode === 'development';
  // 优先级：Shell 环境变量 > .env 文件 > 默认值。
  // 各模式端口：hybrid 5174、全容器 5173、E2E 5175。
  const devPort =
    Number(process.env.VITE_DEV_PORT ?? env.VITE_DEV_PORT) || 5174;
  const apiOrigin =
    process.env.VITE_API_BASE_URL ||
    env.VITE_API_BASE_URL ||
    'http://localhost:8081';
  // WebSocket 源地址由 API 源推导，也可用环境变量覆盖
  const wsOrigin =
    process.env.VITE_WS_URL ||
    env.VITE_WS_URL ||
    apiOrigin.replace(/^http/, 'ws');

  const appVersion = JSON.parse(
    readFileSync(path.resolve(__dirname, 'package.json'), 'utf-8'),
  ).version;

  // 构建号：短 commit。仓库未初始化 / CI 浅克隆时降级为空串，不阻塞构建。
  const gitSha = (() => {
    try {
      return execSync('git rev-parse --short HEAD', {
        stdio: ['ignore', 'pipe', 'ignore'],
        encoding: 'utf8',
      }).trim();
    } catch {
      return '';
    }
  })();
  // 构建时间用 ISO 串，展示时由浏览器转本地时区；不在构建机预格式化。
  const buildTime = new Date().toISOString();

  return {
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
      __GIT_SHA__: JSON.stringify(gitSha),
      __BUILD_TIME__: JSON.stringify(buildTime),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    plugins: [
      tailwindcss(),
      react(),
      {
        name: 'sw-version-replace',
        apply: 'build',
        closeBundle() {
          const swPath = path.resolve(__dirname, 'dist/sw.js');
          try {
            const content = readFileSync(swPath, 'utf-8');
            const replaced = content.replace(/__APP_VERSION__/g, appVersion);
            require('fs').writeFileSync(swPath, replaced);
          } catch {}
        },
      } satisfies Plugin,
      csp({
        directives: {
          'default-src': ["'self'"],
          'script-src': ["'self'", "'strict-dynamic'"],
          'style-src': ["'self'", "'unsafe-inline'"],
          'img-src': ["'self'", 'data:', 'https:'],
          'font-src': ["'self'", 'data:', 'https:'],
          'connect-src': [
            "'self'",
            apiOrigin,
            wsOrigin,
            ...(isDev ? ['http://localhost:*', 'ws://localhost:*'] : []),
          ],
          'frame-src': ["'none'"],
          'object-src': ["'none'"],
          'base-uri': ["'self'"],
          'form-action': ["'self'"],
        },
        hashStyle: 'sha256',
        enabled: env.VITE_ENABLE_STRICT_CSP === 'true',
      }),
      visualizer({ open: false, filename: 'dist/stats.html', gzipSize: true }),
    ],
    server: {
      port: devPort,
      proxy: {
        '/api': {
          target: apiOrigin,
          changeOrigin: true,
          ws: true,
        },
        '/ws': {
          target: wsOrigin,
          ws: true,
        },
      },
    },
    build: {
      outDir: 'dist',
      sourcemap: false,
      minify: 'esbuild',
      cssMinify: true,
      rollupOptions: {
        output: {
          manualChunks: {
            vendor: ['react', 'react-dom', 'react-router-dom'],
            utils: ['axios', 'zustand'],
            sentry: ['@sentry/react', '@sentry/browser'],
            antd: ['antd'],
            // 图标与样式引擎单独成块，避免和组件库挤在同一个大 chunk 里。
            'antd-icons': ['@ant-design/icons'],
            'antd-cssinjs': ['@ant-design/cssinjs'],
            echarts: ['echarts'],
            // 代码高亮只在消息里的代码块出现时才加载。
            syntax: ['react-syntax-highlighter'],
          },
        },
      },
      // 组件库与图表库为按需加载的第三方大包，压缩后仍可能超过 500kB，
      // 属预期体积；此处放宽阈值以免构建被无意义告警淹没。
      chunkSizeWarningLimit: 1200,
    },
    test: {
      globals: true,
      environment: 'jsdom',
      pool: 'vmThreads',
      maxWorkers: 4,
      setupFiles: ['./src/test/global-mocks.tsx', './src/test/setup.tsx'],
      css: false,
      tags: [{ name: 'unit' }, { name: 'integration' }],
      deps: {
        optimizer: {
          ssr: {
            include: [
              'antd',
              '@ant-design/icons',
              'react-syntax-highlighter',
              'reactflow',
              '@ant-design/cssinjs',
              'echarts',
            ],
          },
        },
      },
      testTimeout: 15000,
      hookTimeout: 15000,
      // scripts/ 下是 Node 内置门禁测试，由 npm run test:guard 单独运行。
      exclude: ['e2e/**', 'node_modules/**', 'scripts/**'],
      coverage: {
        provider: 'v8',
        reporter: ['text', 'lcov', 'html'],
        reportsDirectory: './coverage',
        clean: true,
        cleanOnRerun: false,
        processingConcurrency: 1,
        // 拦截器纳入统计后按实测基线校准，门禁保持有效且可通过。
        thresholds: {
          statements: 75,
          branches: 70,
          functions: 70,
          lines: 75,
        },
        include: ['src/**/*.{ts,tsx}'],
        exclude: [
          'src/**/__tests__/**',
          'src/test/**',
          'src/types/**',
          'src/main.tsx',
          'src/App.tsx',
          'src/**/index.ts',
          'src/api/websocket.ts',
          'src/api/hooks.ts',
          'src/utils/logger.ts',
          'src/vite-env.d.ts',
        ],
      },
    },
  };
});
