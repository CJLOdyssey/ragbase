import {
  batchDeleteAdminUsers,
  createAdminUser,
  deleteAdminUser,
  getAdminUserStats,
  listAdminUsers,
  resetUserPassword,
  updateUserRole,
  updateUserStatus,
} from '../../../api/client/adminUsers';
import AdminUsersPage from '../AdminUsersPage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api/client/adminUsers', () => ({
  batchDeleteAdminUsers: vi.fn(),
  listAdminUsers: vi.fn(),
  getAdminUserStats: vi.fn(),
  updateUserRole: vi.fn(),
  updateUserStatus: vi.fn(),
  createAdminUser: vi.fn(),
  resetUserPassword: vi.fn(),
  deleteAdminUser: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: {
      changeLanguage: vi.fn(),
      language: 'zh-CN',
    },
  }),
}));

vi.mock('../../../hooks/useMediaQuery', () => ({
  useIsMobile: () => true,
  useMediaQuery: () => true,
}));

const memberUser = {
  userId: 'user-1',
  email: 'test@example.com',
  name: 'Test User',
  role: 'member',
  isActive: true,
  createdAt: '2024-01-01T00:00:00Z',
  lastActiveAt: null,
};

const auditorUser = {
  userId: 'user-2',
  email: 'auditor@example.com',
  name: 'Auditor User',
  role: 'auditor',
  isActive: true,
  createdAt: '2024-01-02T00:00:00Z',
  lastActiveAt: '2024-02-01T00:00:00Z',
};

describe('AdminUsersPage', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
        },
      },
    });
    vi.clearAllMocks();
    vi.mocked(getAdminUserStats).mockResolvedValue({
      total: 182,
      active: 162,
      inactive: 20,
      admin: 3,
      auditor: 1,
      member: 178,
    });
  });

  const renderWithClient = (ui: React.ReactElement) => {
    return render(
      <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>,
    );
  };

  const listResponse = (users = [memberUser], total = 1) => ({
    users,
    total,
  });

  const openRowMenuAndClick = async (itemText: string, index = 0) => {
    const moreButtons = screen.getAllByRole('button', {
      name: 'admin.users.moreActions',
    });
    fireEvent.click(moreButtons[index]);
    const menu = await waitFor(() => {
      const buttons = screen.getAllByRole('button');
      const item = buttons.find((b) => b.textContent?.trim() === itemText);
      expect(item).toBeDefined();
      return item as HTMLElement;
    });
    fireEvent.click(menu);
  };

  it('renders page title and search input', async () => {
    vi.mocked(listAdminUsers).mockResolvedValue(listResponse([], 0));
    renderWithClient(<AdminUsersPage />);

    await waitFor(() => {
      expect(screen.getByText('admin.users.title')).toBeInTheDocument();
      expect(
        screen.getByPlaceholderText('admin.users.search'),
      ).toBeInTheDocument();
    });
  });

  it('shows empty state when no users', async () => {
    vi.mocked(listAdminUsers).mockResolvedValue(listResponse([], 0));
    renderWithClient(<AdminUsersPage />);

    await waitFor(() => {
      expect(screen.getByText('admin.users.noUsers')).toBeInTheDocument();
    });
  });

  it('renders user list', async () => {
    vi.mocked(listAdminUsers).mockResolvedValue(listResponse());
    renderWithClient(<AdminUsersPage />);

    await waitFor(() => {
      expect(screen.getByText('Test User')).toBeInTheDocument();
      expect(screen.getByText('test@example.com')).toBeInTheDocument();
    });
  });

  it('uses server-side KPI instead of the current page rows', async () => {
    // 当前页全是 member，但 KPI 必须显示全量的 3 名管理员。
    vi.mocked(listAdminUsers).mockResolvedValue(listResponse());
    renderWithClient(<AdminUsersPage />);

    await waitFor(() => {
      expect(screen.getByTestId('stat-total')).toHaveTextContent('182');
      expect(screen.getByTestId('stat-admin')).toHaveTextContent('3');
      expect(screen.getByTestId('stat-auditor')).toHaveTextContent('1');
      expect(screen.getByTestId('stat-member')).toHaveTextContent('178');
      expect(screen.getByTestId('stat-inactive')).toHaveTextContent('20');
    });
  });

  it('sends role and status filters to the server', async () => {
    vi.mocked(listAdminUsers).mockResolvedValue(listResponse());
    renderWithClient(<AdminUsersPage />);

    await waitFor(() => {
      expect(screen.getByText('Test User')).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getByRole('button', { name: 'admin.users.filterRole' }),
    );
    fireEvent.click(screen.getByRole('option', { name: 'admin.roles.auditor' }));

    fireEvent.click(
      screen.getByRole('button', { name: 'admin.users.filterStatus' }),
    );
    fireEvent.click(
      screen.getByRole('option', { name: 'admin.users.inactive' }),
    );

    await waitFor(() => {
      expect(listAdminUsers).toHaveBeenLastCalledWith(
        expect.objectContaining({
          page: 1,
          role: 'auditor',
          status: 'inactive',
        }),
      );
    });
  });

  it('sorts by last active through the table header', async () => {
    vi.mocked(listAdminUsers).mockResolvedValue(listResponse());
    renderWithClient(<AdminUsersPage />);

    await waitFor(() => {
      expect(screen.getByText('Test User')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('admin.users.lastActive'));
    await waitFor(() => {
      expect(listAdminUsers).toHaveBeenLastCalledWith(
        expect.objectContaining({ sortBy: 'last_active', sortOrder: 'desc' }),
      );
    });
  });

  it('keeps an auditor as auditor when opening the role dialog', async () => {
    vi.mocked(listAdminUsers).mockResolvedValue(listResponse([auditorUser]));
    renderWithClient(<AdminUsersPage />);

    await waitFor(() => {
      expect(screen.getByText('Auditor User')).toBeInTheDocument();
    });
    await openRowMenuAndClick('admin.users.role');

    await waitFor(() => {
      expect(screen.getByText('admin.users.roleEditTitle')).toBeInTheDocument();
    });
    // 默认值就是当前角色 —— 不再把 auditor 默认提成 admin。
    expect(screen.getByLabelText('admin.users.roleSelect')).toHaveValue(
      'auditor',
    );
    fireEvent.click(screen.getByText('confirm.confirm'));

    await waitFor(() => {
      expect(updateUserRole).toHaveBeenCalledWith('user-2', 'auditor');
    });
  });

  it('submits the explicitly selected role', async () => {
    vi.mocked(listAdminUsers).mockResolvedValue(listResponse());
    vi.mocked(updateUserRole).mockResolvedValue(undefined);
    renderWithClient(<AdminUsersPage />);

    await waitFor(() => {
      expect(screen.getByText('Test User')).toBeInTheDocument();
    });
    await openRowMenuAndClick('admin.users.role');

    await waitFor(() => {
      expect(screen.getByText('admin.users.roleEditTitle')).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText('admin.users.roleSelect'), {
      target: { value: 'auditor' },
    });
    fireEvent.click(screen.getByText('confirm.confirm'));

    await waitFor(() => {
      expect(updateUserRole).toHaveBeenCalledWith('user-1', 'auditor');
    });
  });

  it('opens confirm dialog when toggling status and calls the API', async () => {
    vi.mocked(listAdminUsers).mockResolvedValue(listResponse());
    vi.mocked(updateUserStatus).mockResolvedValue(undefined);
    renderWithClient(<AdminUsersPage />);

    await waitFor(() => {
      expect(screen.getByText('Test User')).toBeInTheDocument();
    });
    await openRowMenuAndClick('admin.users.disable');

    await waitFor(() => {
      expect(
        screen.getByText('admin.users.confirmStatusChange'),
      ).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('confirm.confirm'));

    await waitFor(() => {
      expect(updateUserStatus).toHaveBeenCalledWith('user-1', false);
    });
  });

  it('resets a password and shows the one-time password', async () => {
    vi.mocked(listAdminUsers).mockResolvedValue(listResponse());
    vi.mocked(resetUserPassword).mockResolvedValue({
      temporaryPassword: 'Tmp#1234abcd',
    });
    renderWithClient(<AdminUsersPage />);

    await waitFor(() => {
      expect(screen.getByText('Test User')).toBeInTheDocument();
    });
    await openRowMenuAndClick('admin.users.resetPassword');

    await waitFor(() => {
      expect(
        screen.getByText('admin.users.resetPasswordConfirm'),
      ).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('confirm.confirm'));

    await waitFor(() => {
      expect(resetUserPassword).toHaveBeenCalledWith('user-1');
      expect(screen.getByDisplayValue('Tmp#1234abcd')).toBeInTheDocument();
    });
  });

  it('creates a user and shows the one-time password', async () => {
    vi.mocked(listAdminUsers).mockResolvedValue(listResponse());
    vi.mocked(createAdminUser).mockResolvedValue({
      user: {
        userId: 'new-user',
        email: 'new@example.com',
        name: 'new',
        role: 'member',
        isActive: true,
        createdAt: '2024-01-01T00:00:00Z',
        lastActiveAt: null,
      },
      temporaryPassword: 'New#Pass123',
    });
    renderWithClient(<AdminUsersPage />);

    await waitFor(() => {
      expect(screen.getByText('Test User')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('admin.users.invite'));
    await waitFor(() => {
      expect(
        screen.getByPlaceholderText('user@example.com'),
      ).toBeInTheDocument();
    });
    fireEvent.change(screen.getByPlaceholderText('user@example.com'), {
      target: { value: 'new@example.com' },
    });
    fireEvent.click(screen.getByText('admin.invite.send'));

    await waitFor(() => {
      expect(createAdminUser).toHaveBeenCalled();
      expect(screen.getByDisplayValue('New#Pass123')).toBeInTheDocument();
    });

    const payload = vi.mocked(createAdminUser).mock.calls[0]?.[0];
    expect(payload).toEqual({
      email: 'new@example.com',
      role: 'member',
      name: undefined,
    });
  });

  it('deletes a user after confirmation', async () => {
    vi.mocked(listAdminUsers).mockResolvedValue(listResponse());
    vi.mocked(deleteAdminUser).mockResolvedValue(undefined);
    renderWithClient(<AdminUsersPage />);

    await waitFor(() => {
      expect(screen.getByText('Test User')).toBeInTheDocument();
    });
    await openRowMenuAndClick('admin.users.delete');

    await waitFor(() => {
      expect(screen.getByText('admin.users.deleteTitle')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('confirm.confirm'));

    await waitFor(() => {
      expect(deleteAdminUser).toHaveBeenCalledWith('user-1');
    });
  });

  it('batch disables the selected accounts', async () => {
    vi.mocked(listAdminUsers).mockResolvedValue(
      listResponse([memberUser, auditorUser], 2),
    );
    vi.mocked(updateUserStatus).mockResolvedValue(undefined);
    renderWithClient(<AdminUsersPage />);

    await waitFor(() => {
      expect(screen.getByText('Test User')).toBeInTheDocument();
    });

    const checkboxes = screen.getAllByLabelText('admin.users.selectUser');
    fireEvent.click(checkboxes[0]);

    await waitFor(() => {
      expect(screen.getByText('admin.users.batchSelected')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('admin.users.batchMenu'));
    fireEvent.click(screen.getByText('admin.users.batchDisable'));
    await waitFor(() => {
      expect(screen.getByText('admin.users.batchConfirm')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('confirm.confirm'));

    await waitFor(() => {
      expect(updateUserStatus).toHaveBeenCalledWith('user-1', false);
    });
  });

  it('batch deletes the selected accounts with its own confirmation', async () => {
    vi.mocked(listAdminUsers).mockResolvedValue(
      listResponse([memberUser, auditorUser], 2),
    );
    vi.mocked(batchDeleteAdminUsers).mockResolvedValue({
      deleted: ['user-1'],
      failed: [],
    });
    renderWithClient(<AdminUsersPage />);

    await waitFor(() => {
      expect(screen.getByText('Test User')).toBeInTheDocument();
    });

    const checkboxes = screen.getAllByLabelText('admin.users.selectUser');
    fireEvent.click(checkboxes[0]);
    await waitFor(() => {
      expect(screen.getByText('admin.users.batchSelected')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('admin.users.batchMenu'));
    fireEvent.click(screen.getByText('admin.users.batchDelete'));
    await waitFor(() => {
      expect(
        screen.getByText('admin.users.batchDeleteConfirm'),
      ).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('confirm.confirm'));

    await waitFor(() => {
      expect(batchDeleteAdminUsers).toHaveBeenCalledWith(['user-1']);
    });
    expect(updateUserStatus).not.toHaveBeenCalled();
  });

  it('renders users with a localized role badge instead of raw backend role', async () => {
    vi.mocked(listAdminUsers).mockResolvedValue(listResponse());
    renderWithClient(<AdminUsersPage />);

    await waitFor(() => {
      expect(screen.getByText('Test User')).toBeInTheDocument();
    });
    expect(screen.getAllByText('admin.roles.member').length).toBeGreaterThan(0);
  });

  it('shows pagination when total > page size', async () => {
    const users = Array.from({ length: 20 }, (_, i) => ({
      ...memberUser,
      userId: `user-${i}`,
      email: `user${i}@example.com`,
      name: `User ${i}`,
    }));
    vi.mocked(listAdminUsers).mockResolvedValue(listResponse(users, 50));
    renderWithClient(<AdminUsersPage />);

    await waitFor(() => {
      expect(screen.getByText('common.prev')).toBeInTheDocument();
      expect(screen.getByText('common.next')).toBeInTheDocument();
    });
  });

  it('moves between pages without resetting the page to zero or getting stuck', async () => {
    const users = Array.from({ length: 20 }, (_, i) => ({
      ...memberUser,
      userId: `user-${i}`,
      email: `user${i}@example.com`,
      name: `User ${i}`,
    }));
    vi.mocked(listAdminUsers).mockResolvedValue(listResponse(users, 50));
    renderWithClient(<AdminUsersPage />);

    await waitFor(() => {
      expect(screen.getByText('common.next')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('common.next'));
    await waitFor(() => {
      expect(listAdminUsers).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 2 }),
      );
    });

    fireEvent.click(screen.getByText('common.prev'));
    await waitFor(() => {
      expect(listAdminUsers).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 1 }),
      );
    });
  });

  it('distinguishes a filtered empty result from a database with no users', async () => {
    vi.mocked(listAdminUsers)
      .mockResolvedValueOnce(listResponse())
      .mockResolvedValue({ users: [], total: 0 });
    renderWithClient(<AdminUsersPage />);

    await waitFor(() => {
      expect(screen.getByText('Test User')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByPlaceholderText('admin.users.search'), {
      target: { value: 'nobody' },
    });

    await waitFor(
      () => {
        expect(screen.getByText('admin.users.noMatch')).toBeInTheDocument();
      },
      { timeout: 1500 },
    );
    expect(screen.queryByText('admin.users.noUsers')).not.toBeInTheDocument();

    // 同屏有两个同文案入口：筛选行右端的常驻按钮 + 空态里的就近按钮。
    // 二者都触发同一个 onClearFilters，点哪一个都验证同一行为。
    fireEvent.click(screen.getAllByText('admin.users.clearFilters')[0]);
    await waitFor(() => {
      expect(screen.queryByText('admin.users.noMatch')).not.toBeInTheDocument();
    });
  });

  it('shows a retryable error state when the list request fails', async () => {
    vi.mocked(listAdminUsers)
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValue(listResponse());
    renderWithClient(<AdminUsersPage />);

    await waitFor(() => {
      expect(screen.getByText('admin.users.loadFailed')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('common.retry'));
    await waitFor(() => {
      expect(screen.getByText('Test User')).toBeInTheDocument();
    });
  });
});
