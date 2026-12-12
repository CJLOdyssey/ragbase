import { TestProviders } from '../../../test/setup';
import type { Conversation } from '../../../types/studio';
import RagBaseSidebar from '../RagBaseSidebar';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({
  user: null as { userId: string; email: string; username: string; roles: string[] } | null,
}));

vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ user: auth.user }),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string) => k,
    i18n: { language: 'zh-CN' },
  }),
}));

// 侧栏从 URL 派生高亮：mock 出 pathname，用例改 pathname 即验证高亮逻辑
const router = vi.hoisted(() => ({
  pathname: '/',
  navigate: vi.fn(),
}));

vi.mock('react-router-dom', () => ({
  useNavigate: () => router.navigate,
  useLocation: () => ({ pathname: router.pathname }),
}));

vi.mock('../sidebar/UserMenu', () => ({
  default: () => <div data-testid="mock-user-menu" />,
}));

const CONV: Conversation = {
  id: 'c1',
  title: '会话一',
  messages: [],
  createdAt: '',
  updatedAt: '',
  runCount: 1,
};

const baseProps = {
  conversations: [CONV],
  activeConvId: null,
  isUserMenuOpen: false,
  setIsUserMenuOpen: vi.fn(),
  setIsSettingsOpen: vi.fn(),
  onOpenModelCenter: vi.fn(),
  setActiveConvId: vi.fn(),
  onDeleteConversation: vi.fn(),
  onRenameConversation: vi.fn(),
  onPinConversation: vi.fn(),
  onNewChat: vi.fn(),
  isSidebarOpen: true,
  onToggleSidebar: vi.fn(),
  isMobile: false,
  onCloseSidebar: vi.fn(),
};

function renderSidebar(extra: Record<string, unknown> = {}) {
  return render(
    <TestProviders>
      <RagBaseSidebar {...baseProps} {...extra} />
    </TestProviders>,
  );
}

describe('RagBaseSidebar', () => {
  beforeEach(() => {
    auth.user = null;
    router.pathname = '/';
    router.navigate.mockClear();
  });

  it.each(['member'])('hides audit and admin nav for %s', (role) => {
    auth.user = { userId: role, email: `${role}@test.com`, username: role, roles: [role] };
    renderSidebar();
    // 四项导航平铺，无分组标题
    expect(screen.queryByText('sidebar.group.analytics')).not.toBeInTheDocument();
    expect(screen.getByText('sidebar.nav.knowledgeBases')).toBeInTheDocument();
    expect(screen.queryByText('sidebar.nav.qualityReport')).not.toBeInTheDocument();
    expect(screen.queryByText('sidebar.nav.retrievalLogs')).not.toBeInTheDocument();
    expect(screen.queryByText('sidebar.nav.userManagement')).not.toBeInTheDocument();
  });

  it.each(['auditor', 'admin'])('shows monitoring nav for %s', (role) => {
    auth.user = { userId: role, email: `${role}@test.com`, username: role, roles: [role] };
    renderSidebar();
    expect(screen.getByText('sidebar.nav.qualityReport')).toBeInTheDocument();
    expect(screen.getByText('sidebar.nav.retrievalLogs')).toBeInTheDocument();
    if (role === 'admin') {
      expect(screen.getByText('sidebar.nav.userManagement')).toBeInTheDocument();
    } else {
      expect(screen.queryByText('sidebar.nav.userManagement')).not.toBeInTheDocument();
    }
  });

  it('exposes stable data-ai hooks for automation', () => {
    auth.user = { userId: 'admin', email: 'admin@test.com', username: 'admin', roles: ['admin'] };
    renderSidebar();
    expect(document.querySelector('[data-ai="nav.knowledge"]')).not.toBeNull();
    expect(document.querySelector('[data-ai="nav.monitoring"]')).not.toBeNull();
    expect(document.querySelector('[data-ai="sidebar.newChat"]')).not.toBeNull();
  });
  it('renders brand, new chat button and conversation list', () => {
    renderSidebar();
    expect(screen.getByText('RagBase')).toBeInTheDocument();
    expect(screen.getByText('sidebar.newChat')).toBeInTheDocument();
    expect(screen.getByText('会话一')).toBeInTheDocument();
    expect(screen.getByTestId('mock-user-menu')).toBeInTheDocument();
  });

  it('triggers onNewChat', () => {
    const onNewChat = vi.fn();
    renderSidebar({ onNewChat });
    fireEvent.click(screen.getByText('sidebar.newChat'));
    expect(onNewChat).toHaveBeenCalled();
  });

  it('collapses via the toggle button', () => {
    const onToggleSidebar = vi.fn();
    renderSidebar({ onToggleSidebar });
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(onToggleSidebar).toHaveBeenCalled();
  });

  it('selecting a conversation activates it', () => {
    const setActiveConvId = vi.fn();
    renderSidebar({ setActiveConvId });
    fireEvent.click(screen.getByText('会话一'));
    expect(setActiveConvId).toHaveBeenCalledWith('c1');
  });

  it('delegates delete to onDeleteConversation via context menu', () => {
    const onDeleteConversation = vi.fn();
    renderSidebar({ onDeleteConversation });
    fireEvent.click(screen.getByRole('button', { name: 'sidebar.more' }));
    fireEvent.click(screen.getByText('confirm.delete'));
    // 删除会话改为「菜单 → 二次确认」：确认前不得直接删，避免误触丢会话。
    expect(onDeleteConversation).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'confirm.delete' }));
    expect(onDeleteConversation).toHaveBeenCalledWith('c1');
  });

  it('mobile drawer: renders overlay when open and closes on overlay click', () => {
    const onCloseSidebar = vi.fn();
    renderSidebar({ isMobile: true, onCloseSidebar });
    // 移动端抽屉打开（isSidebarOpen=true）→ 遮罩存在
    fireEvent.click(screen.getByTestId('sidebar-overlay'));
    expect(onCloseSidebar).toHaveBeenCalled();
  });

  it('mobile drawer: header button closes instead of collapsing', () => {
    const onCloseSidebar = vi.fn();
    const onToggleSidebar = vi.fn();
    renderSidebar({ isMobile: true, onCloseSidebar, onToggleSidebar });
    fireEvent.click(screen.getByRole('button', { name: 'Close sidebar' }));
    expect(onCloseSidebar).toHaveBeenCalled();
    expect(onToggleSidebar).not.toHaveBeenCalled();
  });

  it('mobile drawer: closed state hides overlay and translates aside off-screen', () => {
    renderSidebar({
      isMobile: true,
      isSidebarOpen: false,
      onCloseSidebar: vi.fn(),
    });
    // 关闭态：遮罩不应渲染，aside 应 off-screen
    expect(screen.queryByTestId('sidebar-overlay')).toBeNull();
    const aside = document.querySelector('aside');
    expect(aside?.classList.contains('fixed')).toBe(true);
    expect(aside?.classList.contains('-translate-x-full')).toBe(true);
  });

  it('mobile drawer: locks body scroll while open and restores it after unmount', () => {
    const { unmount } = renderSidebar({ isMobile: true });
    expect(document.body.style.overflow).toBe('hidden');
    unmount();
    expect(document.body.style.overflow).toBe('');
  });

  it('mobile drawer: closes on Escape', () => {
    const onCloseSidebar = vi.fn();
    renderSidebar({ isMobile: true, onCloseSidebar });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCloseSidebar).toHaveBeenCalled();
  });

  it('mobile drawer: closes after navigating to another view', () => {
    const onCloseSidebar = vi.fn();
    renderSidebar({ isMobile: true, onCloseSidebar });
    fireEvent.click(screen.getByText('sidebar.nav.knowledgeBases'));
    expect(router.navigate).toHaveBeenCalledWith('/knowledge-bases');
    expect(onCloseSidebar).toHaveBeenCalled();
  });

  it('highlights the nav entry matching the current URL', () => {
    auth.user = {
      userId: 'admin',
      email: 'admin@test.com',
      username: 'admin',
      roles: ['admin'],
    };
    router.pathname = '/knowledge-bases/kb-1';
    renderSidebar();
    // 详情页仍高亮父级入口
    expect(
      screen.getByText('sidebar.nav.knowledgeBases').closest('button'),
    ).toHaveAttribute('aria-current', 'page');
    expect(
      screen.getByText('sidebar.nav.qualityReport').closest('button'),
    ).not.toHaveAttribute('aria-current');
  });
});
