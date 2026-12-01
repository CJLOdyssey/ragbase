import * as logger from './logger';

export function installGlobalErrorHandlers() {
  if (typeof window === 'undefined') return;

  window.onerror = (message, source, lineno, colno, error) => {
    logger.error('Uncaught error', { message, source, lineno, colno, error });
    return false;
  };

  window.onunhandledrejection = (event) => {
    const reason = event.reason;
    const msg = reason?.message || '';
    if (
      msg.startsWith('Transition was skipped') ||
      msg.startsWith('Transition was aborted')
    ) {
      event.preventDefault();
      return;
    }
    // 可降级来源：用户主动取消（AbortError）与瞬时网络中断。
    // 这些是预期噪声，记 WARN 即可，避免淹没真实错误信号。
    const name = reason?.name || '';
    if (
      name === 'AbortError' ||
      /failed to fetch|networkerror|load failed|network request failed/i.test(msg)
    ) {
      logger.warn('Recoverable promise rejection', { reason });
      return;
    }
    logger.error('Unhandled promise rejection', { reason });
  };
}
