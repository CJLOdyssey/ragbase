import ToggleSwitch from '@/components/shared/ToggleSwitch';
import { expectNoA11yViolations } from '@/test/a11y-setup';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

describe('ToggleSwitch', { tags: ['unit'] }, () => {
  it('renders switch with checked state', () => {
    render(<ToggleSwitch checked={true} onChange={vi.fn()} />);
    const checkbox = screen.getByRole('switch');
    expect(checkbox).toBeChecked();
  });

  it('renders switch with unchecked state', () => {
    render(<ToggleSwitch checked={false} onChange={vi.fn()} />);
    const checkbox = screen.getByRole('switch');
    expect(checkbox).not.toBeChecked();
  });

  it('calls onChange when toggled', () => {
    const onChange = vi.fn();
    render(<ToggleSwitch checked={false} onChange={onChange} />);
    fireEvent.click(screen.getByRole('switch'));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('renders with sm size', () => {
    render(<ToggleSwitch checked={false} onChange={vi.fn()} size="sm" />);
    expect(screen.getByRole('switch').className).toContain('w-9');
  });

  it('renders with md size by default', () => {
    render(<ToggleSwitch checked={false} onChange={vi.fn()} />);
    expect(screen.getByRole('switch').className).toContain('w-11');
  });

  it('has no accessibility violations', async () => {
    const { container } = render(
      <ToggleSwitch checked={false} onChange={() => {}} />,
    );
    await expectNoA11yViolations(container);
  });

  it('has no accessibility violations when checked', async () => {
    const { container } = render(
      <ToggleSwitch checked={true} onChange={() => {}} />,
    );
    await expectNoA11yViolations(container);
  });
});
