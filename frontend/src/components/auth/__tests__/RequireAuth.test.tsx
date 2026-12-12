import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import RequireAuth from '../RequireAuth';

const mocks = vi.hoisted(() => ({
  isAuthenticated: false,
  loading: false,
  openLoginModal: vi.fn(),
}));

vi.mock('../AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: mocks.isAuthenticated,
    loading: mocks.loading,
    openLoginModal: mocks.openLoginModal,
  }),
}));

describe('RequireAuth', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isAuthenticated = false;
    mocks.loading = false;
  });

  it('renders nothing and opens the login modal when unauthenticated', () => {
    const { container } = render(
      <MemoryRouter>
        <RequireAuth />
      </MemoryRouter>,
    );
    expect(container.firstChild).toBeNull();
    expect(mocks.openLoginModal).toHaveBeenCalledTimes(1);
  });

  it('does not claim auth while the session is still loading', () => {
    mocks.loading = true;
    const { container } = render(
      <MemoryRouter>
        <RequireAuth />
      </MemoryRouter>,
    );
    expect(container.firstChild).toBeNull();
    expect(mocks.openLoginModal).not.toHaveBeenCalled();
  });

  it('renders the child outlet when authenticated', () => {
    mocks.isAuthenticated = true;
    render(
      <MemoryRouter initialEntries={['/anything']}>
        <Routes>
          <Route element={<RequireAuth />}>
            <Route
              path="/anything"
              element={<div data-testid="child-page" />}
            />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByTestId('child-page')).toBeInTheDocument();
  });
});
