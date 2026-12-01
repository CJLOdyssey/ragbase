import App from '../App';
import { SettingsProvider } from '../contexts/SettingsContext';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ shouldThrow: false }));

vi.mock('../components/studio/RagBaseWorkstation', () => ({
  default: () => {
    if (state.shouldThrow) throw new Error('boom');
    return <div data-testid="workstation">Workstation</div>;
  },
}));

afterEach(() => {
  state.shouldThrow = false;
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
