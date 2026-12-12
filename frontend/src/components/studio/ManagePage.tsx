import { useRef } from 'react';
import { Outlet } from 'react-router-dom';
import ApiErrorBanner from './ApiErrorBanner';
import DragOverlay from './DragOverlay';
import type { InputToolbarHandle } from '../input/InputToolbar';
import { useDragAndDrop } from './useDragAndDrop';
import { useHomeState } from './useHomeState';

/**
 * 管理页外壳：拖拽遮罩 + API 错误横幅 + 页面本体。
 *
 * 契约：
 * - 参数：无（作为 App.tsx 嵌套路由的壳，子页由 <Outlet /> 渲染）
 * - 返回：<main id="main-content"> 包裹的页面容器
 * - 副作用：无（管理页无输入条，拖拽释放不接收文件，仅展示遮罩）
 * - 边界：聊天页不经过本组件——其 header/main 与拖拽遮罩在 ChatView 内
 */
export default function ManagePage() {
  const s = useHomeState();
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
      <DragOverlay visible={isPageDragOver} />
      {s.apiStatus === 'error' && (
        <ApiErrorBanner message={s.apiError ?? ''} onRetry={() => void s.retryApi()} />
      )}
      <div className="flex-1 overflow-hidden">
        <Outlet />
      </div>
    </main>
  );
}
