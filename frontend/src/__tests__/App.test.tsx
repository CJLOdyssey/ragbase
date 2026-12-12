import App from '../App';
import { SettingsProvider } from '../contexts/SettingsContext';
import { authState } from '../test/authState';
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ shouldThrow: false }));

vi.mock('../components/studio/RagBaseWorkstation', () => ({
  default: () => {
    if (state.shouldThrow) throw new Error('boom');
    return <div data-testid="workstation">Workstation</div>;
  },
}));

afterEach(() => {
  state.shouldThrow = false;
  authState.isAuthenticated = false;
  authState.loading = false;
});

beforeEach(() => {
  // RequireAuth 壳按已登录渲染整棵路由树；登出态由 RequireAuth 自身用例覆盖
  authState.isAuthenticated = true;
  authState.loading = false;
});

describe('App', { tags: ['unit'] }, () => {
  it('renders the workspace at root', async () => {
    render(
      <SettingsProvider>
        <App />
      </SettingsProvider>,
    );

    await vi.waitFor(
      () => {
        expect(screen.getByTestId('workstation')).toBeTruthy();
      },
      { timeout: 5000 },
    );
  });

  it('shows the localized fallback when a route throws', async () => {
    state.shouldThrow = true;
    render(
      <SettingsProvider>
        <App />
      </SettingsProvider>,
    );
    await vi.waitFor(() => {
      expect(screen.getByRole('alert')).toBeTruthy();
    });
  });
});
