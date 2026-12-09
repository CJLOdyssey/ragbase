import { createRef } from 'react';
import HomeScreen from '../HomeScreen';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, options?: string | { defaultValue?: string }) =>
      typeof options === 'string' ? options : options?.defaultValue ?? k,
    i18n: { language: 'zh-CN' },
  }),
}));

vi.mock('../../input/InputToolbar', () => ({
  default: () => <div data-testid="mock-input-toolbar">toolbar</div>,
}));

vi.mock('../GreetingAnimation', () => ({
  default: () => <h1>home.greeting</h1>,
}));

function renderHome(extra: Record<string, unknown> = {}) {
  return render(
    <HomeScreen
      conversationKey={0}
      models={[]}
      selectedModel=""
      onModelChange={vi.fn()}
      onSend={vi.fn()}
      inputToolbarRef={createRef()}
      {...extra}
    />,
  );
}

describe('HomeScreen', () => {
  it('renders subtitle and input toolbar', () => {
    renderHome();
    expect(screen.getByText('home.subtitle')).toBeInTheDocument();
    expect(screen.getByTestId('mock-input-toolbar')).toBeInTheDocument();
  });

  it('shows the greeting heading', () => {
    renderHome();
    expect(screen.getByText('home.greeting')).toBeInTheDocument();
  });

  it('renders no dead feature shortcuts', () => {
    renderHome();
    expect(screen.queryByText('Search')).not.toBeInTheDocument();
  });
});
