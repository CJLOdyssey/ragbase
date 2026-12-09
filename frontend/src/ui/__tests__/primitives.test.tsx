import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/test/a11y-setup';
import Button from '../button';
import Input from '../input';
import Field from '../field';
import Switch from '../switch';

describe('UI primitives', { tags: ['unit'] }, () => {
  it('Button defaults to a transparent legacy shell', () => {
    render(<Button>保存</Button>);
    expect(screen.getByRole('button', { name: '保存' }).className).not.toContain(
      'bg-[var(--color-accent)]',
    );
  });

  it('Button primary variant exposes accent styling and loading state', () => {
    render(
      <Button variant="primary" loading>
        保存
      </Button>,
    );
    const button = screen.getByRole('button', { name: '保存' });
    expect(button.className).toContain('bg-[var(--color-accent)]');
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
  });

  it('Input forwards invalid state and native props', () => {
    render(<Input aria-label="邮箱" invalid placeholder="name@example.com" />);
    const input = screen.getByLabelText('邮箱');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('placeholder', 'name@example.com');
  });

  it('Field renders label, help and error with alert semantics', () => {
    render(
      <Field label="邮箱" htmlFor="email" error="邮箱格式不正确">
        <Input id="email" />
      </Field>,
    );
    expect(screen.getByLabelText('邮箱')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('邮箱格式不正确');
  });

  it('Switch is a focusable role=switch control', () => {
    const onChange = vi.fn();
    render(
      <Switch checked={false} onCheckedChange={onChange} label="减少动效" />,
    );
    const control = screen.getByRole('switch', { name: '减少动效' });
    expect(control.className).toContain('focus-visible:ring-2');
    fireEvent.click(control);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('has no accessibility violations as a composed form row', async () => {
    const { container } = render(
      <div>
        <Field label="邮箱" htmlFor="email-a11y">
          <Input id="email-a11y" />
        </Field>
        <Switch checked={false} onCheckedChange={() => {}} label="减少动效" />
        <Button variant="primary">保存</Button>
      </div>,
    );
    await expectNoA11yViolations(container);
  });
});
