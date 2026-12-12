import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Routes, Route } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { authState } from '../../../test/authState';
import { TestProviders } from '../../../test/setup';
import RootLayout from '../RootLayout';

const mocks = vi.hoisted(() => ({
  listSessions: vi.fn(),
  getSessionDetail: vi.fn(),
  deleteSession: vi.fn(),
  renameSession: vi.fn(),
  pinSession: vi.fn(),
  listModels: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string) => k,
    i18n: { language: 'zh-CN' },
  }),
}));

// RootLayout 的嵌套路由声明由用例用真实 <Routes> 提供；只替换导航与参数 hook。
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return {
    ...actual,
    useNavigate: () => mocks.navigate,
    useParams: () => ({ sessionId: undefined }),
  };
});

vi.mock('../../../api/client/sessions', () => ({
  listSessions: mocks.listSessions,
  getSessionDetail: mocks.getSessionDetail,
  deleteSession: mocks.deleteSession,
  renameSession: mocks.renameSession,
  pinSession: mocks.pinSession,
}));

vi.mock('../../../api/client/models', () => ({
  listModels: mocks.listModels,
}));

vi.mock('../../settings/SettingsModal', () => ({
  default: () => <div data-testid="mock-settings-modal" />,
}));

function renderLayout() {
  return render(
    <TestProviders>
      <Routes>
        <Route element={<RootLayout />}>
          <Route index element={<div data-testid="child-page" />} />
        </Route>
      </Routes>
    </TestProviders>,
  );
}

const desktopMatchMedia = () =>
  ({
    matches: false,
    media: '',
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }) as unknown as MediaQueryList;

describe('RootLayout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    authState.isAuthenticated = false;
    authState.loading = false;
    mocks.listSessions.mockResolvedValue([]);
    mocks.listModels.mockResolvedValue([]);
    mocks.getSessionDetail.mockRejectedValue(new Error('n/a'));
    // 恢复 matchMedia 桌面默认（测试间不泄漏视口状态）
    (window.matchMedia as ReturnType<typeof vi.fn>).mockImplementation(
      desktopMatchMedia,
    );
  });

  it('renders the routed child inside the shell', () => {
    renderLayout();
    expect(screen.getByTestId('child-page')).toBeInTheDocument();
  });

  it('collapses the sidebar', () => {
    renderLayout();
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    // 折叠后侧边栏隐藏（width=0）
    const aside = document.querySelector('aside');
    expect(aside?.classList.contains('w-0')).toBe(true);
  });

  it('starts with the drawer closed on a mobile viewport', () => {
    // 移动视口（<768px）：useIsMobile → true，侧边栏应为收起抽屉态
    (window.matchMedia as ReturnType<typeof vi.fn>).mockImplementation(
      (query: string) =>
        ({
          ...desktopMatchMedia(),
          matches: true,
          media: query,
        }) as unknown as MediaQueryList,
    );
    renderLayout();
    const aside = document.querySelector('aside');
    expect(aside?.classList.contains('fixed')).toBe(true);
    expect(aside?.classList.contains('-translate-x-full')).toBe(true);
    expect(aside?.classList.contains('w-0')).toBe(false);
  });

  it('forces the drawer closed when the viewport crosses to mobile', async () => {
    // 视口缩到手机宽度时，侧边栏应收起为抽屉态。注意：useMediaQuery 的
    // onChange 真正被调用，所以 matchMedia mock 需要可触发的 addEventListener。
    let currentMatches = false;
    const listeners = new Set<() => void>();
    (window.matchMedia as ReturnType<typeof vi.fn>).mockImplementation(
      (query: string) =>
        ({
          get matches() {
            return currentMatches;
          },
          media: query,
          onchange: null,
          addEventListener: vi.fn((_: string, cb: () => void) =>
            listeners.add(cb),
          ),
          removeEventListener: vi.fn((_: string, cb: () => void) =>
            listeners.delete(cb),
          ),
          addListener: vi.fn(),
          removeListener: vi.fn(),
          dispatchEvent: vi.fn(),
        }) as unknown as MediaQueryList,
    );
    renderLayout();
    let aside = document.querySelector('aside');
    expect(aside?.classList.contains('fixed')).toBe(false);

    currentMatches = true;
    act(() => {
      listeners.forEach((cb) => cb());
    });

    await waitFor(() => {
      aside = document.querySelector('aside');
      expect(aside?.classList.contains('fixed')).toBe(true);
      expect(aside?.classList.contains('-translate-x-full')).toBe(true);
    });
  });

  it('starts a new chat via sidebar button', () => {
    renderLayout();
    const newChat = document.querySelector('[data-ai="sidebar.newChat"]');
    expect(newChat).not.toBeNull();
    fireEvent.click(newChat as Element);
    expect(mocks.navigate).toHaveBeenCalledWith('/');
  });

  it('renders conversations from the sessions query when authenticated', async () => {
    authState.isAuthenticated = true;
    mocks.listSessions.mockResolvedValue([
      {
        id: 's1',
        title: '历史会话A',
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        run_count: 1,
        is_pinned: false,
      },
    ]);
    renderLayout();
    expect(await screen.findByText('历史会话A')).toBeInTheDocument();
  });
});
