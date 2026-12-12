import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { AppLogo } from '../icons/logo/AppLogo';
import {
  BookOpen,
  Clock,
  LineChart,
  MessageCircle,
  ModuleIcon,
  PanelLeft,
  Users,
  type LucideIcon,
} from '@/components/icons/modules';
import UiButton from '@/ui/button';
import { useTranslation } from 'react-i18next';
import type { Conversation } from '../../types/studio';
import MemoryPanel from './MemoryPanel';
import { useLocation, useNavigate } from 'react-router-dom';
import ConversationsList from './sidebar/ConversationsList';
import UserMenu from './sidebar/UserMenu';

interface RagBaseSidebarProps {
  conversations: Conversation[];
  activeConvId: string | null;
  isUserMenuOpen: boolean;
  setIsUserMenuOpen: (open: boolean) => void;
  setIsSettingsOpen: (open: boolean) => void;
  /** 打开模型中心页面（/models）；页面化后不再用弹窗。 */
  onOpenModelCenter: () => void;
  setActiveConvId: (id: string | null) => void;
  onDeleteConversation: (convId: string) => void;
  onRenameConversation: (convId: string, title: string) => void;
  onPinConversation: (convId: string) => void;
  onNewChat: () => void;
  isSidebarOpen: boolean;
  onToggleSidebar: () => void;
  /** 移动端：侧边栏渲染为覆盖式抽屉（fixed + 遮罩），关闭按钮点击后收起 */
  isMobile: boolean;
  onCloseSidebar: () => void;
}

const NAV_BTN =
  'w-full flex items-center gap-2.5 px-3 py-2.5 rounded-md text-sm text-[var(--color-text-primary)] hover:bg-[var(--color-surface-hover)] transition-colors duration-150 cursor-pointer border-none bg-transparent text-left';

/* 选中态：品牌容器底（--color-accent-container，亮色 tone 96 / 暗色 tone 26）+ on-tint 蓝字。
 * 不用左侧色条：色条会和「悬停」抢视觉，蓝底 + 蓝字已足够定位当前页。
 * 底色不用"主色 12% 叠灰"：叠加值随底色漂移，且 L* 只有 91，低彩度下读成淡紫；
 * 改为引用品牌色阶档位（hue 252、L* 96），才有企业蓝的观感。文字用 on-tint 而非
 * --color-accent：#2b5fd9 在容器底上仅 4.3:1，on-tint 两侧均 ≥4.8:1（构建断言校验）。 */
const NAV_BTN_ACTIVE = 'font-medium';

interface NavItem {
  /** URL 路径即导航目标；高亮由 pathname 前缀匹配派生 */
  path: string;
  icon: LucideIcon;
  labelKey: string;
  /** 供自动化脚本定位的稳定标识 */
  aiId: string;
  adminOnly?: boolean;
  auditOnly?: boolean;
}

// 导航拍平为一层四项：资源类页面已并入知识库，不再设独立入口
const NAV_ITEMS: NavItem[] = [
  {
    path: '/knowledge-bases',
    icon: BookOpen,
    labelKey: 'sidebar.nav.knowledgeBases',
    aiId: 'nav.knowledge',
  },
  {
    path: '/retrieval-logs',
    icon: Clock,
    labelKey: 'sidebar.nav.retrievalLogs',
    aiId: 'nav.logs',
    auditOnly: true,
  },
  {
    path: '/monitoring',
    icon: LineChart,
    labelKey: 'sidebar.nav.qualityReport',
    aiId: 'nav.monitoring',
    auditOnly: true,
  },
  {
    path: '/admin-users',
    icon: Users,
    labelKey: 'sidebar.nav.userManagement',
    aiId: 'nav.users',
    adminOnly: true,
  },
];

/** 从 pathname 解析高亮的一级入口：先精确匹配，再前缀匹配（详情页高亮父级） */
function resolveActivePath(pathname: string): string | null {
  const exact = NAV_ITEMS.find((item) => pathname === item.path);
  if (exact) return exact.path;
  const prefixed = NAV_ITEMS.find((item) =>
    pathname.startsWith(`${item.path}/`),
  );
  return prefixed?.path ?? null;
}

const RagBaseSidebar = memo(function RagBaseSidebar({
  conversations,
  activeConvId,
  isUserMenuOpen,
  setIsUserMenuOpen,
  setIsSettingsOpen,
  onOpenModelCenter,
  setActiveConvId,
  onDeleteConversation,
  onRenameConversation,
  onPinConversation,
  onNewChat,
  isSidebarOpen,
  onToggleSidebar,
  isMobile,
  onCloseSidebar,
}: RagBaseSidebarProps) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // 当前高亮项由 URL 派生：不再依赖父组件透传的 activeView/onNavigate。
  const activePath = resolveActivePath(pathname);
  const [memorySessionId, setMemorySessionId] = useState<string | null>(null);
  const asideRef = useRef<HTMLElement>(null);

  // 移动端抽屉打开时接管键盘与滚动：Esc 关闭、Tab 不逃出抽屉、body 不跟随滚动
  useEffect(() => {
    if (!isMobile || !isSidebarOpen) return;
    const root = asideRef.current;
    if (!root) return;
    const previous = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusables = () =>
      Array.from(
        root.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.getClientRects().length > 0);

    focusables()[0]?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseSidebar();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = focusables();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previous?.focus?.();
    };
  }, [isMobile, isSidebarOpen, onCloseSidebar]);

  const isAdmin = useMemo(() => {
    return user?.roles?.includes('admin') ?? false;
  }, [user]);
  const isAuditor = useMemo(() => {
    return user?.roles?.includes('auditor') ?? false;
  }, [user]);

  const visibleItems = useMemo(() => {
    return NAV_ITEMS.filter(
      (item) =>
        (!item.adminOnly || isAdmin) &&
        (!item.auditOnly || isAdmin || isAuditor),
    );
  }, [isAdmin, isAuditor]);

  const handleConvSelect = useCallback(
    (conv: Conversation) => {
      setActiveConvId(conv.id);
    },
    [setActiveConvId],
  );

  const handleConvDelete = useCallback(
    (convId: string) => {
      onDeleteConversation(convId);
    },
    [onDeleteConversation],
  );

  return (
    <>
      {/* 移动端覆盖遮罩：抽屉打开时拦截点击关闭 */}
      {isMobile && isSidebarOpen && (
        <div
          data-testid="sidebar-overlay"
          className="fixed inset-0 z-40 bg-[var(--color-scrim-drawer)] md:hidden"
          aria-hidden="true"
          onClick={onCloseSidebar}
        />
      )}
      <aside
        ref={asideRef}
        role={isMobile && isSidebarOpen ? 'dialog' : undefined}
        aria-modal={isMobile && isSidebarOpen ? true : undefined}
        aria-label={
          isMobile && isSidebarOpen ? t('sidebar.ariaLabel') : undefined
        }
        className={`flex flex-col h-full bg-[var(--color-surface-sidebar)] border-r border-r-[var(--color-border)] shrink-0 overflow-hidden transition-[width,min-width,opacity,border-width,transform] duration-200 ease-in-out ${
          isMobile
            ? `fixed inset-y-0 left-0 z-50 w-[280px] max-[399px]:w-[min(88vw,calc(100vw-56px))] ${
                isSidebarOpen
                  ? 'translate-x-0 shadow-2xl'
                  : '-translate-x-full pointer-events-none border-r-0'
              } md:translate-x-0 md:pointer-events-auto`
            : `relative ${
                isSidebarOpen
                  ? 'w-[var(--da-sidebar-width)] min-w-[var(--da-sidebar-width)] opacity-100'
                  : 'w-0 min-w-0 opacity-0 pointer-events-none border-r-0'
              }`
        }`}
      >
        {/* 头部：logo + 切换按钮。padding-top 由 .sidebar-brand-row 提供（与页头标题同轴） */}
        <div className="sidebar-brand-row flex items-center justify-between gap-3 px-4 pb-3 shrink-0 mb-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl overflow-hidden shrink-0">
              <AppLogo size={40} />
            </div>
            <span className="font-semibold text-lg text-[var(--color-text-primary)] tracking-[-0.02em] truncate">
              RagBase
            </span>
          </div>
          <UiButton
            className="flex items-center justify-center w-10 h-10 bg-transparent border-none rounded-lg text-[var(--color-text-primary)] cursor-pointer transition-[color,background] duration-150 hover:bg-[var(--color-surface-hover)] shrink-0"
            onClick={isMobile ? onCloseSidebar : onToggleSidebar}
            aria-label={isMobile ? 'Close sidebar' : 'Collapse sidebar'}
          >
            <ModuleIcon icon={PanelLeft} size="nav" />
          </UiButton>
        </div>

        {/* 新建聊天 —— 主要操作 */}
        <div className="px-4 shrink-0">
          <UiButton
            className="w-full flex items-center justify-center gap-2 h-10 px-4 bg-[var(--color-surface-control)] border border-[var(--color-border)] rounded-full text-sm font-medium text-[var(--color-text-primary)] cursor-pointer hover:bg-[var(--color-surface-hover)] active:scale-[0.98] transition-[transform,background] duration-150"
            onClick={onNewChat}
            data-ai="sidebar.newChat"
          >
            <ModuleIcon
              icon={MessageCircle}
              size="button"
              className="text-[var(--color-text-primary)]"
            />
            <span>{t('sidebar.newChat')}</span>
          </UiButton>
        </div>

        {/* 一级导航：四项权限页（模型中心已收进底部用户菜单，不再单独入口） */}
        <nav className="px-4 shrink-0 mt-4 flex flex-col gap-0.5">
          {visibleItems.map(({ path, icon: Icon, labelKey, aiId }) => {
            const isActive = activePath === path;
            return (
            <UiButton
              key={path}
              onClick={() => {
                navigate(path);
                if (isMobile) onCloseSidebar();
              }}
              className={`${NAV_BTN} ${isActive ? NAV_BTN_ACTIVE : ''}`}
              style={
                isActive
                  ? {
                      background: 'var(--color-accent-container)',
                      color: 'var(--color-accent-on-tint)',
                    }
                  : undefined
              }
              data-ai={aiId}
              aria-current={isActive ? 'page' : undefined}
            >
              <ModuleIcon
                icon={Icon}
                size="nav"
                className={
                  isActive
                    ? 'shrink-0 text-[var(--color-accent-on-tint)]'
                    : 'shrink-0'
                }
              />
              <span>{t(labelKey)}</span>
            </UiButton>
            );
          })}
        </nav>

        {/* 可滚动内容 */}
        <div className="flex-1 pt-7 px-4 flex flex-col">
          <div className="flex flex-col min-h-0 flex-1 -mr-4">
            <div className="px-2 py-0.5 text-sm font-medium leading-[22px] text-[var(--color-text-subtle)] shrink-0">
              {t('sidebar.recentConversations')}
            </div>
            <ConversationsList
              conversations={conversations}
              activeConvId={activeConvId}
              onSelect={handleConvSelect}
              onDelete={handleConvDelete}
              onRename={onRenameConversation}
              onPin={onPinConversation}
              onMemories={setMemorySessionId}
              onNewChat={onNewChat}
            />
          </div>
        </div>

        {/* 记忆面板遮罩 */}
        {memorySessionId && (
          <div className="absolute inset-0 z-10 bg-[var(--color-surface-sidebar)] flex flex-col">
            <MemoryPanel
              sessionId={memorySessionId}
              onClose={() => setMemorySessionId(null)}
            />
          </div>
        )}

        {/* 用户菜单 —— 底部固定 */}
        <UserMenu
          isUserMenuOpen={isUserMenuOpen}
          setIsUserMenuOpen={setIsUserMenuOpen}
          setIsSettingsOpen={setIsSettingsOpen}
          onOpenModelCenter={onOpenModelCenter}
        />
      </aside>
    </>
  );
});

export default RagBaseSidebar;
