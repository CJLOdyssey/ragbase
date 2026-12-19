import { createContext, useContext, type ReactNode } from 'react';
import { PanelLeft } from '@/components/icons/modules';
import UiButton from '@/ui/button';
import '../../styles/sidebar-toggle.css';

interface SidebarToggleValue {
  isSidebarOpen: boolean;
  onToggle: () => void;
}

const SidebarToggleContext = createContext<SidebarToggleValue | null>(null);

/** 把「侧栏开关」下沉给各页页头，避免再单开一条 56px 的通栏 header。 */
export function SidebarToggleProvider({
  value,
  children,
}: {
  value: SidebarToggleValue;
  children: ReactNode;
}) {
  return (
    <SidebarToggleContext.Provider value={value}>
      {children}
    </SidebarToggleContext.Provider>
  );
}

export function useSidebarToggle() {
  return useContext(SidebarToggleContext);
}

/**
 * 「打开侧栏」按钮：侧栏收起时出现在页头标题行最左侧，
 * 借页头自身的左内边距占位，标题仍落在原内容列（与下方列表同轴）。
 * 侧栏展开时不渲染，页头版式与改动前完全一致。
 */
export default function SidebarToggle({
  className = '',
}: {
  className?: string;
}) {
  const ctx = useSidebarToggle();
  if (!ctx || ctx.isSidebarOpen) return null;

  return (
    <UiButton
      type="button"
      onClick={ctx.onToggle}
      aria-label="Open sidebar"
      data-ai="nav.openSidebar"
      className={`sidebar-toggle ${className}`.trim()}
    >
      <PanelLeft size={18} />
    </UiButton>
  );
}
