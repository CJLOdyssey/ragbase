import React from 'react';
import ReactDOM from 'react-dom/client';
import * as Sentry from '@sentry/react';
import App from './App';
import { SettingsProvider } from './contexts/SettingsContext';
import { installGlobalErrorHandlers } from './utils/errorHandler';
import { getStorageManager } from './utils/storage';
import Logger from './utils/logger';
import './i18n/index';
import './styles/tailwind-entry.css';
import './styles/modals/index.css';
import './styles/antd/index.css';

// 验证 localStorage 旧数据
getStorageManager().validateAll();

Sentry.init({
  dsn: import.meta.env.VITE_SENTRY_DSN || '',
  environment: import.meta.env.MODE,
  integrations: [
    Sentry.browserTracingIntegration(),
    Sentry.replayIntegration(),
  ],
  tracesSampleRate: 1.0,
  replaysSessionSampleRate: 0.1,
  replaysOnErrorSampleRate: 1.0,
  enabled: !!import.meta.env.VITE_SENTRY_DSN,
});

installGlobalErrorHandlers();

// 提示词选择器已下线：清理历史遗留的选择，避免旧值继续影响 /runs 请求。
try {
  localStorage.removeItem('ragbase-selected-prompt');
} catch {
  // 存储不可用时忽略
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .catch((e) => Logger.warn('[sw] 注册失败', e));
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <Sentry.ErrorBoundary fallback={<p>An error has occurred</p>} showDialog>
    <React.StrictMode>
      <SettingsProvider>
        <App />
      </SettingsProvider>
    </React.StrictMode>
  </Sentry.ErrorBoundary>,
);
