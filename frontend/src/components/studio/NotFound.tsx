import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import UiButton from '@/ui/button';

/**
 * 404 页：未定义 URL 的兜底。
 *
 * 契约：
 * - 参数：无
 * - 返回：错误文案 + 「返回首页」按钮
 * - 异常：无
 * - 副作用：无
 * - 边界：任何不在路由表内的路径（App.tsx 的 * 路由渲染本组件）
 */
export default function NotFound() {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <main
      id="main-content"
      className="flex-1 flex flex-col items-center justify-center gap-4 overflow-hidden bg-[var(--color-surface)]"
      role="alert"
    >
      <h1 className="text-2xl font-semibold text-[var(--color-text-primary)]">
        {t('common.notFound.title')}
      </h1>
      <p className="text-sm text-[var(--color-text-muted)]">
        {t('common.notFound.hint')}
      </p>
      <UiButton
        type="button"
        onClick={() => navigate('/')}
        className="h-9 px-4 rounded-md text-sm font-medium cursor-pointer bg-[var(--color-accent)] text-[var(--color-accent-on-tint)] border-none hover:opacity-90"
      >
        {t('common.notFound.backHome')}
      </UiButton>
    </main>
  );
}
