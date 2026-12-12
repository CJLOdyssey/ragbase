import {
  lazy,
  Suspense,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { StyleProvider } from '@ant-design/cssinjs';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ConfigProvider, theme } from 'antd';
import { ErrorBoundary, type FallbackProps } from 'react-error-boundary';
import { useTranslation } from 'react-i18next';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './components/auth/AuthContext';
import LoginModal from './components/auth/LoginModal';
import RequireAuth from './components/auth/RequireAuth';
import RootLayout from './components/studio/RootLayout';
import { useSettings } from './contexts/SettingsContext';
import { palette } from './theme/palette';
import { useResolvedIsDark } from './theme/useResolvedTheme';
import Logger from './utils/logger';
import { ToastProvider } from './utils/useToast';

const CSS_VARS = {
  accent: '--color-accent',
} as const;

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failureCount, error) => {
        const status = (error as { status?: number } | null)?.status;
        if (typeof status === 'number' && status >= 400 && status < 500) {
          return false;
        }
        return failureCount < 2;
      },
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

const ChatView = lazy(() => import('./components/studio/ChatView'));
const ManagePage = lazy(() => import('./components/studio/ManagePage'));
const NotFound = lazy(() => import('./components/studio/NotFound'));

function RouteFallback() {
  return (
    <div className="h-dvh w-full" aria-busy="true" role="status">
      <div className="h-14 border-b border-[var(--color-border)]" />
      <div className="p-6 space-y-4">
        <div className="h-10 w-2/5 rounded-md bg-[var(--color-surface-hover)]" />
        <div className="h-64 w-full rounded-md bg-[var(--color-surface-hover)]" />
      </div>
    </div>
  );
}

function Fallback({ error, resetErrorBoundary }: FallbackProps) {
  const { t } = useTranslation();
  const message = (error as Error)?.message || t('common.unknownError');
  Logger.error('React render error caught by ErrorBoundary', {
    error: error as Error,
  });

  return (
    <div
      className="flex flex-col items-center justify-center h-dvh gap-4 p-8 text-center text-[var(--color-text-muted)]"
      role="alert"
    >
      <h2>{t('common.appError')}</h2>
      <p>{message}</p>
      <div className="flex items-center justify-center gap-3">
        <button
          className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md text-sm font-medium cursor-pointer border-none transition-colors duration-150 bg-[var(--color-surface-hover)] text-[var(--color-text-primary)] hover:bg-[var(--color-surface-elevated)]"
          onClick={resetErrorBoundary}
        >
          {t('common.retry')}
        </button>
        <button
          className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md text-sm font-medium cursor-pointer border-none transition-colors duration-150 bg-[var(--color-accent)] text-[var(--color-text-on-accent)] hover:brightness-110"
          onClick={() => window.location.reload()}
        >
          {t('common.reload')}
        </button>
      </div>
    </div>
  );
}

function logError(error: unknown) {
  Logger.error('App Error Boundary triggered', { error: error as Error });
}

function AppInit() {
  return null;
}

function AuthGate({ children }: { children: ReactNode }) {
  const { loginModalOpen, closeLoginModal } = useAuth();

  return (
    <>
      {children}
      {loginModalOpen && <LoginModal onClose={closeLoginModal} />}
    </>
  );
}

function getCssVar(name: string): string {
  if (typeof document === 'undefined') return '';
  return (
    getComputedStyle(document.documentElement).getPropertyValue(name).trim() ||
    ''
  );
}

function subscribeToAccent(onStoreChange: () => void) {
  // 主题类名或内联样式变化时重新读取 CSS 变量。
  const observer = new MutationObserver(onStoreChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'style'],
  });
  return () => observer.disconnect();
}

function ThemedApp() {
  const { effective } = useSettings();
  const { t } = useTranslation();
  // 主题预览期间 antd 必须跟随草稿（effective），否则 DOM 已切浅色、
  // antd 还是深色算法，弹窗正文与背景对比度不达标。
  const isDark = useResolvedIsDark(effective.theme);
  const colors = palette[isDark ? 'dark' : 'light'];
  // CSS 变量是外部样式状态；订阅 DOM 变化，避免 effect 同步回写 state。
  const accentColor = useSyncExternalStore(
    subscribeToAccent,
    () => getCssVar(CSS_VARS.accent) || '#2b5fd9',
    () => '#2b5fd9',
  );

  // cssinjs 运行时支持 { name, dependencies } 对象（useStyleRegister 读取
// layer.name 包 @layer），但当前安装版本 .d.ts 声明滞后为 boolean——
// 用本地接口对齐运行时契约，避免 `as unknown as` 双跳转逃生舱。
interface AntdLayer {
  name: string;
}
const antdLayer: AntdLayer = { name: 'antd' };

return (
    <StyleProvider layer={antdLayer as unknown as boolean}>
      <ConfigProvider
        theme={{
          algorithm: isDark ? theme.darkAlgorithm : theme.defaultAlgorithm,
          token: {
            colorPrimary: accentColor,
            colorInfo: accentColor,
            // 语义三色必须由令牌接管：否则 antd 的 Alert / Tag / message 用 antd 自带
            // 红绿灯，和列表里的状态徽标（--color-*）形成两套语义色，亮色下还会打架。
            colorError: colors.danger,
            colorSuccess: colors.success,
            colorWarning: colors.warning,
            colorBgContainer: colors.surface,
            colorBgElevated: colors.surfaceRaised,
            colorText: colors.textPrimary,
            colorTextSecondary: colors.textSecondary,
            colorBorder: colors.border,
            colorBgTextHover: colors.surfaceHover,
            // tooltip / 反色浮层底：暗色沿用 antd 中性灰；浅色不用纯黑（#000/85%
            // 叠白得 #262626，OLED 上发死黑），改 #1F1F1F/92% 的反色表面
            colorBgSpotlight: isDark ? '#424242' : 'rgba(31, 31, 31, 0.92)',
            borderRadius: 6,
            fontSize: 14,
          },
          components: {
            Button: {
              defaultBg: colors.surfaceRaised,
              colorBgContainer: colors.surfaceRaised,
            },
            Pagination: {
              itemBg: 'transparent',
              itemActiveBg: accentColor,
              itemInputBg: 'transparent',
            },
            // 全站 tooltip 统一：最大宽 280、层级与 --z-tooltip 对齐
            Tooltip: {
              maxWidth: 280,
              zIndexPopup: 600,
            },
          },
        }}
      >
        <a
          className="skip-link"
          href="#main-content"
          style={{
            position: 'absolute',
            top: '-100%',
            left: 8,
            zIndex: 9999,
            padding: '8px 16px',
            background: accentColor,
            color: '#fff',
            borderRadius: '0 0 var(--radius-btn) var(--radius-btn)',
            fontSize: 14,
            textDecoration: 'none',
          }}
          onFocus={(e) => {
            (e.target as HTMLElement).style.top = '0';
          }}
          onBlur={(e) => {
            (e.target as HTMLElement).style.top = '-100%';
          }}
        >
          {t('common.skipToContent')}
        </a>
        <AuthProvider>
          <BrowserRouter>
            <ToastProvider>
              <AuthGate>
                <AppInit />
                <ErrorBoundary
                  FallbackComponent={Fallback}
                  onError={logError}
                >
                  <Suspense fallback={<RouteFallback />}>
                    <Routes>
                    <Route element={<RequireAuth />}>
                      <Route element={<RootLayout />}>
                        <Route index element={<ChatView />} />
                        <Route path="chat/:sessionId" element={<ChatView />} />
                        <Route path="models" element={<ManagePage />} />
                        <Route path="knowledge-bases" element={<ManagePage />} />
                        <Route path="knowledge-items" element={<ManagePage />} />
                        <Route path="monitoring" element={<ManagePage />} />
                        <Route path="retrieval-logs" element={<ManagePage />} />
                        <Route path="admin-users" element={<ManagePage />} />
                        <Route path="*" element={<NotFound />} />
                      </Route>
                    </Route>
                    </Routes>
                  </Suspense>
                </ErrorBoundary>
              </AuthGate>
            </ToastProvider>
          </BrowserRouter>
        </AuthProvider>
      </ConfigProvider>
    </StyleProvider>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemedApp />
    </QueryClientProvider>
  );
}
