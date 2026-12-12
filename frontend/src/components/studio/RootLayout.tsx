import { useCallback } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import Modals from './Modals';
import RagBaseSidebar from './RagBaseSidebar';
import { SidebarToggleProvider } from './SidebarToggle';
import { useHomeState } from './useHomeState';
import { useIsMobile } from '../../hooks/useMediaQuery';

/**
 * 受保护路由外壳：侧栏 + 移动端抽屉逻辑 + Modals。
 *
 * 契约：
 * - 参数：无（<Outlet /> 渲染页面本体：ChatView / ManagePage / NotFound）
 * - 返回：侧栏 + 主区容器
 * - 副作用：会话选中/新建时导航到 `/`；移动端收起抽屉
 * - 边界：activeView 等视图状态由侧栏自行从 URL 派生，本组件不再透传
 */
export default function RootLayout() {
  const s = useHomeState();
  const navigate = useNavigate();
  const isMobile = useIsMobile();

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

  const handleCloseSettings = useCallback(
    () => s.setIsSettingsOpen(false),
    [s],
  );

  /** 模型中心入口：页面化后统一走路由，不再打开弹窗。 */
  const handleOpenModelCenter = useCallback(
    () => navigate('/models'),
    [navigate],
  );

  return (
    <div className="h-dvh w-full flex flex-col overflow-hidden bg-[var(--color-surface)] text-[var(--color-text-secondary)]">
      <SidebarToggleProvider
        value={{ isSidebarOpen: s.isSidebarOpen, onToggle: handleToggleSidebar }}
      >
        <div className="flex flex-1 overflow-hidden relative">
          <RagBaseSidebar
            conversations={s.conversations}
            activeConvId={s.activeConvId}
            isUserMenuOpen={s.isUserMenuOpen}
            setIsUserMenuOpen={s.setIsUserMenuOpen}
            setIsSettingsOpen={s.setIsSettingsOpen}
            onOpenModelCenter={handleOpenModelCenter}
            setActiveConvId={handleSetActiveConvId}
            onDeleteConversation={s.handleDeleteConversation}
            onRenameConversation={s.handleRenameConversation}
            onPinConversation={s.handlePinConversation}
            onNewChat={handleNewChat}
            isSidebarOpen={s.isSidebarOpen}
            onToggleSidebar={handleToggleSidebar}
            isMobile={isMobile}
            onCloseSidebar={() => s.setIsSidebarOpen(false)}
          />
          <Outlet />
        </div>
      </SidebarToggleProvider>

      <Modals
        isSettingsOpen={s.isSettingsOpen}
        onCloseSettings={handleCloseSettings}
      />
    </div>
  );
}
