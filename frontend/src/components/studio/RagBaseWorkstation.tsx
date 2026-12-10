import { lazy, Suspense, useCallback, useMemo, useRef } from 'react';
import InputToolbar, { type InputToolbarHandle } from '../input/InputToolbar';
import UiButton from '@/ui/button';
import { useLocation, useNavigate } from 'react-router-dom';
import { type VirtuosoHandle } from 'react-virtuoso';
import HomeScreen from './HomeScreen';
import MessagesPanel from './MessagesPanel';
import Modals from './Modals';
import RagBaseSidebar from './RagBaseSidebar';
import { SidebarToggleProvider } from './SidebarToggle';
import { useAutoScroll } from './useAutoScroll';
import { useDragAndDrop } from './useDragAndDrop';
import { useHomeState } from './useHomeState';
import { pathToView, viewToPath } from './viewRoutes';
import WorkstationHeader from './WorkstationHeader';
import { useIsMobile } from '../../hooks/useMediaQuery';

const KnowledgeItemsPage = lazy(
  () => import('../knowledge-items/KnowledgeItemsPage'),
);
const KnowledgeItemDetailPage = lazy(
  () => import('../knowledge-items/KnowledgeItemDetailPage'),
);
const QualityMonitor = lazy(() => import('../monitoring/QualityMonitor'));
const RetrievalLogPage = lazy(
  () => import('../retrieval-logs/RetrievalLogPage'),
);
const AdminUsersPage = lazy(() => import('../admin/AdminUsersPage'));
const KnowledgeBasePage = lazy(
  () => import('../knowledge-base/KnowledgeBasePage'),
);
const KnowledgeBaseDetailPage = lazy(
  () => import('../knowledge-base/KnowledgeBaseDetailPage'),
);
const KnowledgeImportPage = lazy(
  () => import('../knowledge-items/import-page/KnowledgeImportPage'),
);
const ModelCenterPage = lazy(() => import('../settings/model-center/ModelCenterPage'));

export type ManageView =
  | 'chat'
  | 'knowledgeItems'
  | 'monitoring'
  | 'retrieval-logs'
  | 'admin-users'
  | 'knowledge-bases'
  | 'models';

/**
 * 管理页分派：把 `activeView → 页面` 的映射从主组件里抽出来。
 * 主组件原本已贴着复杂度上限（15），每加一个页面都会溢出；
 * 用 switch 集中表达，新增页面只需在这里加一个 case。
 */
function ManageViewSwitch({
  activeView,
  pathname,
}: {
  activeView: ManageView;
  pathname: string;
}) {
  switch (activeView) {
    case 'knowledgeItems':
      return pathname.startsWith('/knowledge-items/') ? (
        <KnowledgeItemDetailPage />
      ) : (
        <KnowledgeItemsPage />
      );
    case 'monitoring':
      return <QualityMonitor />;
    case 'retrieval-logs':
      return <RetrievalLogPage />;
    case 'admin-users':
      return <AdminUsersPage />;
    case 'models':
      return <ModelCenterPage />;
    case 'knowledge-bases':
      if (pathname.endsWith('/import')) {
        return <KnowledgeImportPage />;
      }
      return pathname.startsWith('/knowledge-bases/') ? (
        <KnowledgeBaseDetailPage />
      ) : (
        <KnowledgeBasePage />
      );
    default:
      return null;
  }
}

export default function RagBaseWorkstation() {
  const s = useHomeState();
  const location = useLocation();
  const navigate = useNavigate();
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputToolbarRef = useRef<InputToolbarHandle>(null);
  const virtuosoRef = useRef<VirtuosoHandle>(null);
  const chatScrollerRef = useRef<HTMLElement | null>(null);
  const activeView = useMemo(
    () => pathToView(location.pathname),
    [location.pathname],
  );
  const isMobile = useIsMobile();
  const {
    isPageDragOver,
    handlePageDragOver,
    handlePageDragLeave,
    handlePageDrop,
  } = useDragAndDrop(inputToolbarRef);

  const navigateToView = useCallback(
    (view: ManageView) => navigate(viewToPath(view), { replace: false }),
    [navigate],
  );

  useAutoScroll(
    virtuosoRef,
    chatScrollerRef,
    s.displayMessages,
    s.activeConvId,
  );

  // 移动端选中会话后自动收起抽屉（桌面端无此需求），防止遮罩覆盖消息区。
  const handleSetActiveConvId = useCallback(
    (id: string | null) => {
      navigateToView('chat');
      s.setActiveConvId(id);
      if (isMobile) s.setIsSidebarOpen(false);
    },
    [navigateToView, s, isMobile],
  );

  const handleNewChat = useCallback(() => {
    navigateToView('chat');
    s.handleNewChat();
    if (isMobile) s.setIsSidebarOpen(false);
  }, [navigateToView, s, isMobile]);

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

  return (
    <div className="h-dvh w-full flex flex-col overflow-hidden bg-[var(--color-surface)] text-[var(--color-text-secondary)]">
      <SidebarToggleProvider value={sidebarToggle}>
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
            onCloseSidebar={handleCloseSidebar}
            activeView={activeView}
            onNavigate={navigateToView}
          />

          <div className="flex flex-col flex-1 overflow-hidden">
            {/* 管理页不再保留顶部通栏：内容直接顶到页面顶部，侧栏收起时的
              「打开侧栏」入口并入各页页头标题行（见 SidebarToggle）。
              聊天页仍保留 header —— 消息区需要顶部留白，也是那里唯一的侧栏入口。 */}
            {activeView === 'chat' && (
              <WorkstationHeader
                isSidebarOpen={s.isSidebarOpen}
                onToggleSidebar={handleToggleSidebar}
              />
            )}

            <main
              className={`flex-1 flex flex-col min-w-0 overflow-hidden relative bg-[var(--color-surface)] ${isPageDragOver ? 'ring-2 ring-inset ring-[var(--color-accent)]' : ''}`}
              id="main-content"
              onDragOver={handlePageDragOver}
              onDragLeave={handlePageDragLeave}
              onDrop={handlePageDrop}
            >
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
              {activeView === 'chat' ? (
                <div className="flex-1 flex flex-col overflow-hidden">
                  <div className="flex-1 flex flex-col bg-[var(--color-surface)]">
                    {s.hasMessages ? (
                      <MessagesPanel
                        hasMessages={s.hasMessages}
                        displayMessages={s.displayMessages}
                        messagesEndRef={messagesEndRef}
                        onSwitchBranch={s.handleSwitchBranch}
                        virtuosoRef={virtuosoRef}
                        scrollerRef={chatScrollerRef}
                      />
                    ) : (
                      <HomeScreen
                        conversationKey={0}
                        models={s.models}
                        selectedModel={s.selectedModel}
                        onModelChange={s.setSelectedModel}
                        onSend={(text, files) => s.handleSend(text, files)}
                        onConfigureModels={handleOpenModelCenter}
                        inputToolbarRef={inputToolbarRef}
                        isRunning={s.isRunning}
                        onStop={s.handleStop}
                        sessionId={s.activeConvId}
                        knowledgeBaseIds={s.sessionKBIds}
                        onKBChange={s.setSessionKBIds}
                      />
                    )}
                  </div>

                  {s.hasMessages && (
                    <InputToolbar
                      ref={inputToolbarRef}
                      onSend={(text, files) => s.handleSend(text, files)}
                      models={s.models}
                      selectedModel={s.selectedModel}
                      onModelChange={s.setSelectedModel}
                      placeholder={s.t('home.placeholder')}
                      commands={[]}
                      onConfigureModels={handleOpenModelCenter}
                      isRunning={s.isRunning}
                      onStop={s.handleStop}
                      sessionId={s.activeConvId}
                      knowledgeBaseIds={s.sessionKBIds}
                      onKBChange={s.setSessionKBIds}
                    />
                  )}
                </div>
              ) : (
                <div className="flex-1 overflow-hidden">
                  <Suspense
                    fallback={
                      <div className="h-full flex items-center justify-center text-sm text-[var(--color-text-muted)]">
                        {s.t('common.loading')}
                      </div>
                    }
                  >
                    <ManageViewSwitch
                      activeView={activeView}
                      pathname={location.pathname}
                    />
                  </Suspense>
                </div>
              )}
            </main>
          </div>
        </div>
      </SidebarToggleProvider>

      <Modals
        isSettingsOpen={s.isSettingsOpen}
        onCloseSettings={handleCloseSettings}
      />
    </div>
  );
}
