import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import NotFound from '../NotFound';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));

describe('NotFound', () => {
  it('renders the error copy and a back-to-home button', () => {
    render(
      <MemoryRouter>
        <NotFound />
      </MemoryRouter>,
    );
    expect(screen.getByText('common.notFound.title')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'common.notFound.backHome' }),
    ).toBeInTheDocument();
  });

  it('navigates home when the back button is clicked', () => {
    render(
      <MemoryRouter initialEntries={['/some/bad/path']}>
        <Routes>
          <Route path="/" element={<div data-testid="home" />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'common.notFound.backHome' }),
    );
    expect(screen.getByTestId('home')).toBeInTheDocument();
  });
});
