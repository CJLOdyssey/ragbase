import UserMenu from '../UserMenu';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string) => k,
    i18n: { language: 'zh-CN' },
  }),
}));

const { authMock } = vi.hoisted(() => ({
  authMock: {
    user: null,
    isAuthenticated: false,
    loading: false,
    logout: vi.fn(),
    openLoginModal: vi.fn(),
  },
}));

vi.mock('../../../auth/AuthContext', () => ({
  useAuth: () => authMock,
}));

beforeEach(() => {
  authMock.user = null;
  authMock.isAuthenticated = false;
  authMock.loading = false;
});

function renderMenu(extra: Record<string, unknown> = {}) {
  return render(
    <UserMenu
      isUserMenuOpen
      setIsUserMenuOpen={vi.fn()}
      setIsSettingsOpen={vi.fn()}
      onOpenModelCenter={vi.fn()}
      {...extra}
    />,
  );
}

describe('UserMenu', () => {
  it('renders nothing when closed', () => {
    render(
      <UserMenu
        isUserMenuOpen={false}
        setIsUserMenuOpen={vi.fn()}
        setIsSettingsOpen={vi.fn()}
        onOpenModelCenter={vi.fn()}
      />,
    );
    expect(screen.queryByText('sidebar.modelCenter')).not.toBeInTheDocument();
  });

  it('opens model center page via menu item', () => {
    authMock.isAuthenticated = true;
    authMock.user = { username: 'alice', email: 'alice@example.com' };
    const onOpenModelCenter = vi.fn();
    renderMenu({ onOpenModelCenter });
    fireEvent.click(screen.getByText('sidebar.modelCenter'));
    expect(onOpenModelCenter).toHaveBeenCalledTimes(1);
  });

  it('opens settings via menu item', () => {
    authMock.isAuthenticated = true;
    authMock.user = { username: 'alice', email: 'alice@example.com' };
    const setIsSettingsOpen = vi.fn();
    renderMenu({ setIsSettingsOpen });
    fireEvent.click(screen.getByText('sidebar.settings'));
    expect(setIsSettingsOpen).toHaveBeenCalledWith(true);
  });

  it('shows login instead of guest on the bottom row and opens the login modal', () => {
    const setIsUserMenuOpen = vi.fn();
    renderMenu({ setIsUserMenuOpen });
    expect(screen.getByText('user.login')).toBeInTheDocument();
    expect(screen.queryByText('user.guest')).not.toBeInTheDocument();
    // 访客不再有上弹菜单，登录入口就是底部这一行
    expect(screen.queryByText('sidebar.modelCenter')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /user.login/ }));
    expect(authMock.openLoginModal).toHaveBeenCalled();
    expect(setIsUserMenuOpen).not.toHaveBeenCalled();
  });

  it('reveals the menu card when hovering the guest row', async () => {
    const user = userEvent.setup();
    render(
      <UserMenu
        isUserMenuOpen={false}
        setIsUserMenuOpen={vi.fn()}
        setIsSettingsOpen={vi.fn()}
        onOpenModelCenter={vi.fn()}
      />,
    );
    expect(document.querySelector('[data-ai="userMenu.popover"]')).toBeNull();
    const trigger = screen.getByRole('button', { name: /user.login/ });
    await user.hover(trigger);
    expect(
      document.querySelector('[data-ai="userMenu.popover"]'),
    ).not.toBeNull();
    expect(screen.getByText('sidebar.modelCenter')).toBeInTheDocument();
    // 登录只出现在底部行，卡片里不再重复
    expect(screen.getAllByText('user.login')).toHaveLength(1);
    expect(screen.queryByText('sidebar.logout')).not.toBeInTheDocument();
    await user.unhover(trigger);
    expect(document.querySelector('[data-ai="userMenu.popover"]')).toBeNull();
  });

  it('shows masked account email and logout for authenticated users', () => {
    authMock.isAuthenticated = true;
    authMock.user = { username: 'alice', email: 'alice@example.com' };
    const setIsUserMenuOpen = vi.fn();
    renderMenu({ setIsUserMenuOpen });
    expect(screen.getByText('ali*****ce@example.com')).toBeInTheDocument();
    expect(screen.queryByText('alice@example.com')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('sidebar.logout'));
    expect(authMock.logout).toHaveBeenCalled();
  });

  it('replaces the bottom row status with the account module', () => {
    authMock.isAuthenticated = true;
    authMock.user = { username: 'alice', email: 'alice@example.com' };
    renderMenu({});
    expect(screen.queryByText('user.onlineStatus')).not.toBeInTheDocument();
    expect(
      document.querySelector('[data-ai="userMenu.account"]'),
    ).not.toBeNull();
  });

  it('shows loading skeletons while auth loading', () => {
    authMock.loading = true;
    authMock.isAuthenticated = true;
    renderMenu({});
    expect(screen.queryByText('user.login')).not.toBeInTheDocument();
    expect(screen.queryByText('alice')).not.toBeInTheDocument();
    expect(screen.queryByText('sidebar.modelCenter')).not.toBeInTheDocument();
  });

  it('closes on Escape keydown', () => {
    const setIsUserMenuOpen = vi.fn();
    renderMenu({ setIsUserMenuOpen });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(setIsUserMenuOpen).toHaveBeenCalledWith(false);
  });

  it('hides the account module and status for guests', () => {
    renderMenu({});
    expect(document.querySelector('[data-ai="userMenu.account"]')).toBeNull();
    expect(screen.queryByText('user.notLoggedIn')).not.toBeInTheDocument();
    expect(screen.queryByText('user.guest')).not.toBeInTheDocument();
  });

  it('toggles open state via the user button', () => {
    authMock.isAuthenticated = true;
    authMock.user = { username: 'alice', email: 'alice@example.com' };
    const setIsUserMenuOpen = vi.fn();
    render(
      <UserMenu
        isUserMenuOpen={false}
        setIsUserMenuOpen={setIsUserMenuOpen}
        setIsSettingsOpen={vi.fn()}
        onOpenModelCenter={vi.fn()}
      />,
    );
    const btn = screen.getByRole('button', { name: /ali\*+ce@example\.com/ });
    fireEvent.click(btn);
    expect(setIsUserMenuOpen).toHaveBeenCalledWith(true);
  });

  it('closes the menu when already open', () => {
    authMock.isAuthenticated = true;
    authMock.user = { username: 'alice', email: 'alice@example.com' };
    const setIsUserMenuOpen = vi.fn();
    renderMenu({ setIsUserMenuOpen });
    fireEvent.click(
      screen.getByRole('button', { name: /ali\*+ce@example\.com/ }),
    );
    expect(setIsUserMenuOpen).toHaveBeenCalledWith(false);
  });
});
