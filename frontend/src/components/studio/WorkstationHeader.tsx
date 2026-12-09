import { PanelLeft } from '@/components/icons/modules';
import UiButton from '@/ui/button';

interface WorkstationHeaderProps {
  isSidebarOpen: boolean;
  onToggleSidebar: () => void;
}

export default function WorkstationHeader({
  isSidebarOpen,
  onToggleSidebar,
}: WorkstationHeaderProps) {
  return (
    <header className="h-14 flex items-center px-4 flex-shrink-0 z-40 bg-[var(--color-surface)]" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
      {/* 仅侧边栏收起时显示打开按钮：移动端初始抽屉收起即出现，
          抽屉打开后由遮罩/抽屉内按钮关闭，此处不再显示（避免重复入口） */}
      {!isSidebarOpen && (
        <UiButton
          type="button"
          className="flex items-center justify-center w-10 h-10 bg-transparent border-none rounded-lg text-[var(--color-text-muted)] cursor-pointer hover:text-[var(--color-text-primary)] hover:bg-[var(--color-surface-hover)] mr-3"
          onClick={onToggleSidebar}
          aria-label="Open sidebar"
        >
          <PanelLeft size={20} />
        </UiButton>
      )}
      <div className="flex-1" />
    </header>
  );
}
