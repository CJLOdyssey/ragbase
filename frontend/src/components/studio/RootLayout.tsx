import { useCallback, useMemo } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import Modals from './Modals';
import RagBaseSidebar from './RagBaseSidebar';
import { SidebarToggleProvider } from './SidebarToggle';
import { useHomeState } from './useHomeState';
import { pathToChildView, pathToView, viewToPath } from './viewRoutes';
import { ShellContext, type ShellContextValue } from './ShellContext';
import { useIsMobile } from '../../hooks/useMediaQuery';

/**
 * 受保护路由外壳：侧栏 + 移动端抽屉逻辑 + Modals。
 * <Outlet /> 渲染页面本体（聊天页 ChatView / 管理页 ManagePage / 404）。
 * activeView/childView 由 URL 派生后写入 ShellContext——侧栏高亮与页面分派
 * 读取同一事实源，消除 RootLayout→页面→侧栏 的 prop 平铺（architecture.md §3）。
 */
export default function RootLayout() {
  const s = useHomeState();
  const location = useLocation();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const activeView = useMemo(() => pathToView(location.pathname), [location.pathname]);
  const childView = useMemo(() => pathToChildView(location.pathname), [location.pathname]);

  const navigateToView = useCallback(
    (view: ReturnType<typeof pathToView>) =>
      navigate(viewToPath(view), { replace: false }),
    [navigate],
  );

  // 移动端选中会话后自动收起抽屉（桌面端无此需求），防止遮罩覆盖消息区。
  const handleSetActiveConvId = useCallback(
    (id: string | null) => {
      navigate('/');
      s.setActiveConvId(id);
      if (isMobile) s.setIsSidebarOpen(false);
    },
    [navigate, s, isMobile],
  );

  const handleNewChat = useCallback(() => {
    navigate('/');
    s.handleNewChat();
    if (isMobile) s.setIsSidebarOpen(false);
  }, [navigate, s, isMobile]);

  const handleToggleSidebar = useCallback(
    () => s.setIsSidebarOpen((prev) => !prev),
    [s],
  );

  const handleCloseSidebar = useCallback(() => s.setIsSidebarOpen(false), [s]);

  const handleCloseSettings = useCallback(
    () => s.setIsSettingsOpen(false),
    [s],
  );

  /** 模型中心入口：页面化后统一走路由，不再打开弹窗。 */
  const handleOpenModelCenter = useCallback(
    () => navigate('/models'),
    [navigate],
  );

  const sidebarToggle = useMemo(
    () => ({ isSidebarOpen: s.isSidebarOpen, onToggle: handleToggleSidebar }),
    [s.isSidebarOpen, handleToggleSidebar],
  );

  const shell: ShellContextValue = {
    activeView,
    childView,
    pathname: location.pathname,
    conversations: s.conversations,
    activeConvId: s.activeConvId,
    isUserMenuOpen: s.isUserMenuOpen,
    setIsUserMenuOpen: s.setIsUserMenuOpen,
    setIsSettingsOpen: s.setIsSettingsOpen,
    onOpenModelCenter: handleOpenModelCenter,
    setActiveConvId: handleSetActiveConvId,
    onDeleteConversation: s.handleDeleteConversation,
    onRenameConversation: s.handleRenameConversation,
    onPinConversation: s.handlePinConversation,
    onNewChat: handleNewChat,
    isSidebarOpen: s.isSidebarOpen,
    onToggleSidebar: handleToggleSidebar,
    isMobile,
    onCloseSidebar: handleCloseSidebar,
    onNavigate: navigateToView,
  };

  return (
    <div className="h-dvh w-full flex flex-col overflow-hidden bg-[var(--color-surface)] text-[var(--color-text-secondary)]">
      <SidebarToggleProvider value={sidebarToggle}>
        <div className="flex flex-1 overflow-hidden relative">
          <RagBaseSidebar
            activeView={shell.activeView}
            conversations={shell.conversations}
            activeConvId={shell.activeConvId}
            isUserMenuOpen={shell.isUserMenuOpen}
            setIsUserMenuOpen={shell.setIsUserMenuOpen}
            setIsSettingsOpen={shell.setIsSettingsOpen}
            onOpenModelCenter={shell.onOpenModelCenter}
            setActiveConvId={shell.setActiveConvId}
            onDeleteConversation={shell.onDeleteConversation}
            onRenameConversation={shell.onRenameConversation}
            onPinConversation={shell.onPinConversation}
            onNewChat={shell.onNewChat}
            isSidebarOpen={shell.isSidebarOpen}
            onToggleSidebar={shell.onToggleSidebar}
            isMobile={shell.isMobile}
            onCloseSidebar={shell.onCloseSidebar}
            onNavigate={shell.onNavigate}
          />
          <ShellContext.Provider value={shell}>
            <Outlet />
          </ShellContext.Provider>
        </div>
      </SidebarToggleProvider>

      <Modals
        isSettingsOpen={s.isSettingsOpen}
        onCloseSettings={handleCloseSettings}
      />
    </div>
  );
}
