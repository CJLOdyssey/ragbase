import { fireEvent, render, screen } from '@testing-library/react';
import { memo, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { SettingsProvider, useSettings } from '../SettingsContext';

vi.mock('../../utils/storage', () => ({
  STORAGE_KEYS: { settings: 'settings' },
}));

const Consumer = memo(function Consumer({ onRender }: { onRender: () => void }) {
  useSettings();
  onRender();
  return <div data-testid="consumer" />;
});

function Harness({ onRender }: { onRender: () => void }) {
  const [, setTick] = useState(0);
  return (
    <SettingsProvider>
      <Consumer onRender={onRender} />
      <button type="button" onClick={() => setTick((v) => v + 1)}>
        rerender
      </button>
    </SettingsProvider>
  );
}

describe('SettingsContext', { tags: ['unit'] }, () => {
  it('does not re-render consumers when the provider parent re-renders', () => {
    const onRender = vi.fn();
    render(<Harness onRender={onRender} />);
    const initial = onRender.mock.calls.length;

    fireEvent.click(screen.getByRole('button', { name: 'rerender' }));

    expect(onRender.mock.calls.length).toBe(initial);
  });
});
