import { SettingsProvider, useSettings } from '@/contexts/SettingsContext';
import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

function TestConsumer({
  onRender,
}: {
  onRender?: (s: ReturnType<typeof useSettings>) => void;
}) {
  const settings = useSettings();
  onRender?.(settings);
  return (
    <div>
      <span data-testid="theme">{settings.settings.theme}</span>
      <span data-testid="fontSize">{settings.settings.fontSize}</span>
      <span data-testid="sendMode">{settings.settings.sendMode}</span>
    </div>
  );
}

describe('SettingsContext', { tags: ['unit'] }, () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove('dark');
    document.documentElement.style.removeProperty('--fs-scale');
    document.documentElement.classList.remove('reduce-motion');
  });

  it('renders with default settings', () => {
    render(
      <SettingsProvider>
        <TestConsumer />
      </SettingsProvider>,
    );
    expect(screen.getByTestId('theme').textContent).toBe('dark');
    expect(screen.getByTestId('fontSize').textContent).toBe('14');
    expect(screen.getByTestId('sendMode').textContent).toBe('enter');
  });

  it('applies dark theme class on mount', () => {
    render(
      <SettingsProvider>
        <TestConsumer />
      </SettingsProvider>,
    );
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('sets the type scale variable on mount', () => {
    render(
      <SettingsProvider>
        <TestConsumer />
      </SettingsProvider>,
    );
    expect(document.documentElement.style.getPropertyValue('--fs-scale')).toBe(
      '1',
    );
  });

  it('keeps draft changes in memory until committed', () => {
    let settings!: ReturnType<typeof useSettings>;
    render(
      <SettingsProvider>
        <TestConsumer
          onRender={(s) => {
            settings = s;
          }}
        />
      </SettingsProvider>,
    );
    act(() => {
      settings.beginDraft();
    });
    act(() => {
      settings.patchDraft({ fontSize: 20 });
    });
    // 生效值走草稿，基线不变、也不落盘
    expect(document.documentElement.style.getPropertyValue('--fs-scale')).toBe(
      '1.4286',
    );
    expect(screen.getByTestId('fontSize').textContent).toBe('14');
    expect(
      JSON.parse(localStorage.getItem('ragbase-settings') || '{}').fontSize,
    ).toBe(14);

    act(() => {
      settings.commitDraft();
    });
    expect(screen.getByTestId('fontSize').textContent).toBe('20');
    expect(
      JSON.parse(localStorage.getItem('ragbase-settings') || '{}').fontSize,
    ).toBe(20);
  });

  it('discarding a draft restores the committed baseline', () => {
    let settings!: ReturnType<typeof useSettings>;
    render(
      <SettingsProvider>
        <TestConsumer
          onRender={(s) => {
            settings = s;
          }}
        />
      </SettingsProvider>,
    );
    act(() => {
      settings.beginDraft();
    });
    act(() => {
      settings.patchDraft({ accent: 'rose', reduceMotion: true });
    });
    expect(document.documentElement.classList.contains('reduce-motion')).toBe(
      true,
    );
    act(() => {
      settings.discardDraft();
    });
    expect(document.documentElement.classList.contains('reduce-motion')).toBe(
      false,
    );
  });

  it('loads settings from localStorage', () => {
    localStorage.setItem(
      'ragbase-settings',
      JSON.stringify({ theme: 'light', fontSize: 18, sendMode: 'ctrl-enter' }),
    );
    render(
      <SettingsProvider>
        <TestConsumer />
      </SettingsProvider>,
    );
    expect(screen.getByTestId('theme').textContent).toBe('light');
    expect(screen.getByTestId('fontSize').textContent).toBe('18');
    expect(screen.getByTestId('sendMode').textContent).toBe('ctrl-enter');
  });

  it('persists settings to localStorage on update', () => {
    let settings!: ReturnType<typeof useSettings>;
    render(
      <SettingsProvider>
        <TestConsumer
          onRender={(s) => {
            settings = s;
          }}
        />
      </SettingsProvider>,
    );
    act(() => {
      settings.updateSettings({ theme: 'light', fontSize: 20 });
    });
    const saved = JSON.parse(localStorage.getItem('ragbase-settings') || '{}');
    expect(saved.theme).toBe('light');
    expect(saved.fontSize).toBe(20);
  });

  it('handles corrupted localStorage gracefully', () => {
    localStorage.setItem('ragbase-settings', 'invalid-json{{{');
    render(
      <SettingsProvider>
        <TestConsumer />
      </SettingsProvider>,
    );
    // 应回退到默认值
    expect(screen.getByTestId('theme').textContent).toBe('dark');
  });

  it('sanitizes out-of-range values from localStorage', () => {
    localStorage.setItem(
      'ragbase-settings',
      JSON.stringify({
        theme: 'purple',
        fontSize: 999,
        sendMode: 'space',
        accent: 'neon',
        reduceMotion: 'yes',
      }),
    );
    render(
      <SettingsProvider>
        <TestConsumer />
      </SettingsProvider>,
    );
    // 枚举回默认、字号夹到上限，避免坏值把 --fs-scale 放大成畸形比例
    expect(screen.getByTestId('theme').textContent).toBe('dark');
    expect(screen.getByTestId('fontSize').textContent).toBe('20');
    expect(screen.getByTestId('sendMode').textContent).toBe('enter');
    expect(document.documentElement.style.getPropertyValue('--fs-scale')).toBe(
      '1.4286',
    );
  });

  it('stamps the storage payload with a version', () => {
    render(
      <SettingsProvider>
        <TestConsumer />
      </SettingsProvider>,
    );
    const saved = JSON.parse(localStorage.getItem('ragbase-settings') || '{}');
    expect(saved.version).toBe(1);
  });

  it('switches theme from dark to light', () => {
    let settings!: ReturnType<typeof useSettings>;
    render(
      <SettingsProvider>
        <TestConsumer
          onRender={(s) => {
            settings = s;
          }}
        />
      </SettingsProvider>,
    );
    act(() => {
      settings.updateSettings({ theme: 'light' });
    });
    expect(screen.getByTestId('theme').textContent).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('handles system theme preference', () => {
    let settings!: ReturnType<typeof useSettings>;
    render(
      <SettingsProvider>
        <TestConsumer
          onRender={(s) => {
            settings = s;
          }}
        />
      </SettingsProvider>,
    );
    act(() => {
      settings.updateSettings({ theme: 'system' });
    });
    expect(screen.getByTestId('theme').textContent).toBe('system');
  });

  describe('useSettings error boundary', () => {
    it('throws when used outside SettingsProvider', () => {
      function BadConsumer() {
        useSettings();
        return null;
      }
      expect(() => render(<BadConsumer />)).toThrow(
        'useSettings must be used within SettingsProvider',
      );
    });
  });
});
