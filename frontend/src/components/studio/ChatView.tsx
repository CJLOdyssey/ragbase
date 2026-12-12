import { useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import ApiErrorBanner from './ApiErrorBanner';
import DragOverlay from './DragOverlay';
import InputToolbar, { type InputToolbarHandle } from '../input/InputToolbar';
import HomeScreen from './HomeScreen';
import MessagesPanel from './MessagesPanel';
import { useAutoScroll } from './useAutoScroll';
import { useDragAndDrop } from './useDragAndDrop';
import { useHomeState } from './useHomeState';
import WorkstationHeader from './WorkstationHeader';
import type { VirtuosoHandle } from 'react-virtuoso';

/**
 * 聊天页（/ 与 /chat/:sessionId）：会话路由、消息面板、输入条。
 * 外壳（侧栏/Modals）由 RootLayout 承接；本页自持 header 与主区，
 * 因为聊天区需要顶栏留白与拖拽接收（文件落到输入条）。
 */
export default function ChatView() {
  const s = useHomeState();
  const navigate = useNavigate();
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputToolbarRef = useRef<InputToolbarHandle>(null);
  const virtuosoRef = useRef<VirtuosoHandle>(null);
  const chatScrollerRef = useRef<HTMLElement | null>(null);
  const {
    isPageDragOver,
    handlePageDragOver,
    handlePageDragLeave,
    handlePageDrop,
  } = useDragAndDrop(inputToolbarRef);

  useAutoScroll(
    virtuosoRef,
    chatScrollerRef,
    s.displayMessages,
    s.activeConvId,
  );

  /** 模型中心入口：页面化后统一走路由，不再打开弹窗。 */
  const handleOpenModelCenter = useCallback(
    () => navigate('/models'),
    [navigate],
  );

  const handleToggleSidebar = useCallback(
    () => s.setIsSidebarOpen((prev) => !prev),
    [s],
  );

  return (
    <>
      <WorkstationHeader
        isSidebarOpen={s.isSidebarOpen}
        onToggleSidebar={handleToggleSidebar}
      />
      <main
        id="main-content"
        className={`flex-1 flex flex-col min-w-0 overflow-hidden relative bg-[var(--color-surface)] ${isPageDragOver ? 'ring-2 ring-inset ring-[var(--color-accent)]' : ''}`}
        onDragOver={handlePageDragOver}
        onDragLeave={handlePageDragLeave}
        onDrop={handlePageDrop}
      >
        <DragOverlay visible={isPageDragOver} />
        {s.apiStatus === 'error' && (
          <ApiErrorBanner
            message={s.apiError ?? ''}
            onRetry={() => void s.retryApi()}
          />
        )}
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
      </main>
    </>
  );
}
