import { useTranslation } from 'react-i18next';
import UiButton from '@/ui/button';

/**
 * API 错误横幅：后端不可达时置顶提示并提供重试。
 *
 * 契约：
 * - 参数：message — 错误文案；onRetry — 重试回调
 * - 返回：message 为空时不渲染
 * - 副作用：无（重试动作由调用方持有）
 */
export default function ApiErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  if (!message) return null;
  return (
    <div
      className="px-4 py-2 bg-[var(--color-danger-strong)] text-[var(--color-text-on-accent)] text-center text-sm font-medium animate-[fadeIn_0.3s_ease] flex items-center justify-center gap-3"
      role="alert"
    >
      {message}
      <UiButton
        type="button"
        className="bg-[var(--color-surface)] text-[var(--color-danger)] border-none py-px px-3 rounded text-sm cursor-pointer font-semibold leading-[1.6] hover:opacity-80"
        onClick={onRetry}
      >
        {t('common.retry')}
      </UiButton>
    </div>
  );
}
