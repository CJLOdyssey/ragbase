import { createContext, useContext } from 'react';
import type {
  ManageChildView,
  ManageView,
} from './viewTypes';
import type { Conversation } from '../../types/studio';

/**
 * 路由外壳（侧栏/移动端抽屉）共享状态。
 *
 * 治理理由：root layout 的 nav 态、抽屉开关、用户菜单位置等由 useHomeState 派生，
 * 侧栏与页面本体都要消费；走 props 会向深层子组件平铺 10+ 个 prop，
 * 违反 architecture.md §3（props > 8 / 层级 > 3 必须 Context）。
 *
 * 边界：只放外壳状态；activeView/childView 由 RootLayout 从 URL 派生写入。
 */
export interface ShellContextValue {
  /** 当前激活的路由视图，由 RootLayout 从 URL 派生写入 */
  activeView: ManageView;
  /** 视图内二级页（详情/导入），阶段 B 起由嵌套路由直读，视图根页忽略 */
  childView: ManageChildView;
  /** 当前 pathname，供侧栏高亮与页面分派读取（阶段 B 后随 viewRoutes 删除） */
  pathname: string;
  conversations: Conversation[];
  activeConvId: string | null;
  isUserMenuOpen: boolean;
  setIsUserMenuOpen: (open: boolean) => void;
  setIsSettingsOpen: (open: boolean) => void;
  onOpenModelCenter: () => void;
  setActiveConvId: (id: string | null) => void;
  onDeleteConversation: (convId: string) => void;
  onRenameConversation: (convId: string, title: string) => void;
  onPinConversation: (convId: string) => void;
  onNewChat: () => void;
  isSidebarOpen: boolean;
  onToggleSidebar: () => void;
  isMobile: boolean;
  onCloseSidebar: () => void;
  onNavigate: (view: ManageView) => void;
}

export const ShellContext = createContext<ShellContextValue | null>(null);

export function useShell(): ShellContextValue {
  const ctx = useContext(ShellContext);
  if (!ctx) throw new Error('useShell must be used within ShellContext.Provider');
  return ctx;
}
