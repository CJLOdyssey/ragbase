import Modals from '../Modals';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../settings/SettingsModal', () => ({
  default: () => <div data-testid="settings-modal" />,
}));

describe('Modals', () => {
  it('renders nothing when closed', () => {
    render(<Modals isSettingsOpen={false} onCloseSettings={vi.fn()} />);
    expect(screen.queryByTestId('settings-modal')).not.toBeInTheDocument();
  });

  it('renders SettingsModal when open', () => {
    render(<Modals isSettingsOpen onCloseSettings={vi.fn()} />);
    expect(screen.getByTestId('settings-modal')).toBeInTheDocument();
  });

  // 模型中心已迁为 /models 一级页面，不再经 Modals 挂载弹窗。
});
