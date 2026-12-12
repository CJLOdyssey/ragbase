import { useTranslation } from 'react-i18next';

/**
 * 页面级拖拽遮罩：聊天页与管理页共用，拖入文件时覆盖内容区提示释放。
 *
 * 契约：
 * - 参数：visible — 是否处于拖拽悬停态
 * - 返回：visible 为 true 时渲染遮罩，否则 null
 * - 边界：纯展示，不承接事件（命中测试交给外层 main 的 drag 事件）
 */
export default function DragOverlay({ visible }: { visible: boolean }) {
  const { t } = useTranslation();
  if (!visible) return null;
  return (
    <div className="fixed inset-0 flex items-center justify-center bg-[var(--accent-8-on-overlay)] border-[3px] border-dashed border-[var(--color-accent)] z-[var(--z-modal-backdrop)] text-xl font-bold text-[var(--color-accent)] pointer-events-none animate-[fadeIn_0.15s_ease]">
      <span>{t('fileAttach.dropHere')}</span>
    </div>
  );
}
