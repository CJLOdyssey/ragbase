import { Suspense, useRef } from 'react';
import UiButton from '@/ui/button';
import type { InputToolbarHandle } from '../input/InputToolbar';
import { useShell } from './ShellContext';
import { useDragAndDrop } from './useDragAndDrop';
import { useHomeState } from './useHomeState';
import ManageViewSwitch from './ManageViewSwitch';

/**
 * 管理页外壳（/models、/knowledge-bases 等管理视图）：拖拽遮罩 + API 错误横幅 + 页面本体。
 * 聊天页（/、/chat/:sessionId）不经过本组件——其头部、main 与拖拽遮罩在 ChatView 内。
 */
export default function ManagePage() {
  const s = useHomeState();
  const { activeView, childView } = useShell();
  const inputToolbarRef = useRef<InputToolbarHandle>(null);
  const {
    isPageDragOver,
    handlePageDragOver,
    handlePageDragLeave,
    handlePageDrop,
  } = useDragAndDrop(inputToolbarRef);

  return (
    <main
      className={`flex-1 flex flex-col min-w-0 overflow-hidden relative bg-[var(--color-surface)] ${isPageDragOver ? 'ring-2 ring-inset ring-[var(--color-accent)]' : ''}`}
      id="main-content"
      onDragOver={handlePageDragOver}
      onDragLeave={handlePageDragLeave}
      onDrop={handlePageDrop}
    >
      {/* 管理页拖拽遮罩：无聊天输入条，遮罩与释放统一在本外壳承接 */}
      {isPageDragOver && (
        <div className="fixed inset-0 flex items-center justify-center bg-[var(--accent-8-on-overlay)] border-[3px] border-dashed border-[var(--color-accent)] z-[var(--z-modal-backdrop)] text-xl font-bold text-[var(--color-accent)] pointer-events-none animate-[fadeIn_0.15s_ease]">
          <span>{s.t('fileAttach.dropHere')}</span>
        </div>
      )}
      {s.apiStatus === 'error' && s.apiError && (
        <div
          className="px-4 py-2 bg-[var(--color-danger-strong)] text-[var(--color-text-on-accent)] text-center text-sm font-medium animate-[fadeIn_0.3s_ease] flex items-center justify-center gap-3"
          role="alert"
        >
          {s.apiError}
          <UiButton
            type="button"
            className="bg-[var(--color-surface)] text-[var(--color-danger)] border-none py-px px-3 rounded text-sm cursor-pointer font-semibold leading-[1.6] hover:opacity-80"
            onClick={() => void s.retryApi()}
          >
            {s.t('common.retry')}
          </UiButton>
        </div>
      )}
      <div className="flex-1 overflow-hidden">
        <Suspense
          fallback={
            <div className="h-full flex items-center justify-center text-sm text-[var(--color-text-muted)]">
              {s.t('common.loading')}
            </div>
          }
        >
          <ManageViewSwitch activeView={activeView} childView={childView} />
        </Suspense>
      </div>
    </main>
  );
}
