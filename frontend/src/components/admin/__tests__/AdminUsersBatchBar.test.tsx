import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import AdminUsersBatchBar, { type BatchAction } from '../AdminUsersBatchBar';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { count?: number }) =>
      options?.count === undefined ? key : `${key}:${options.count}`,
    i18n: { language: 'zh-CN' },
  }),
}));

function actions(overrides?: Partial<BatchAction>): BatchAction[] {
  return [
    {
      id: 'disable',
      label: 'admin.users.batchDisable',
      danger: true,
      onRun: vi.fn(),
      ...overrides,
    },
  ];
}

describe('AdminUsersBatchBar', () => {
  it('renders nothing while nothing is selected', () => {
    const { container } = render(
      <AdminUsersBatchBar
        selectedCount={0}
        actions={actions()}
        onClearSelection={() => {}}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders the selected count and an outlined action for a single action', () => {
    const onRun = vi.fn();
    render(
      <AdminUsersBatchBar
        selectedCount={2}
        actions={actions({ onRun })}
        onClearSelection={() => {}}
      />,
    );

    expect(screen.getByText('admin.users.batchSelected:2')).toBeInTheDocument();
    fireEvent.click(screen.getByText('admin.users.batchDisable'));
    expect(onRun).toHaveBeenCalledTimes(1);
    // 单动作时不渲染下拉，避免「点开只有一个选项」。
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('collapses multiple actions into a menu and runs only the chosen one', () => {
    const disable = vi.fn();
    const remove = vi.fn();
    render(
      <AdminUsersBatchBar
        selectedCount={3}
        actions={[
          { id: 'disable', label: 'stop', danger: true, onRun: disable },
          { id: 'delete', label: 'remove', danger: true, onRun: remove },
        ]}
        onClearSelection={() => {}}
      />,
    );

    fireEvent.click(screen.getByText('admin.users.batchMenu'));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(screen.getAllByRole('menuitem')).toHaveLength(2);

    fireEvent.click(screen.getByText('remove'));
    expect(remove).toHaveBeenCalledTimes(1);
    expect(disable).not.toHaveBeenCalled();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('disables every action while a batch is running', () => {
    render(
      <AdminUsersBatchBar
        selectedCount={1}
        busy
        actions={actions()}
        onClearSelection={() => {}}
      />,
    );
    const action = screen.getByText('admin.users.batchDisable');
    expect(action).toBeDisabled();
    expect(action).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('admin.users.clearSelection')).toBeDisabled();
  });

  it('clears the current selection', () => {
    const onClearSelection = vi.fn();
    render(
      <AdminUsersBatchBar
        selectedCount={4}
        actions={actions()}
        onClearSelection={onClearSelection}
      />,
    );
    fireEvent.click(screen.getByText('admin.users.clearSelection'));
    expect(onClearSelection).toHaveBeenCalledTimes(1);
  });
});
