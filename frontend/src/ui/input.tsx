import { forwardRef } from 'react';
import type { InputHTMLAttributes } from 'react';

export type InputSize = 'sm' | 'md' | 'lg';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  uiSize?: InputSize;
  invalid?: boolean;
}

const SIZE: Record<InputSize, string> = {
  sm: 'h-8 px-2.5 text-sm',
  md: 'h-9 px-3 text-sm',
  lg: 'h-11 px-3.5 text-sm',
};

/**
 * 输入框原子。`uiSize` / `invalid` 不传时完全透传，由调用方 `className` 控制样式。
 */
const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { uiSize, invalid, className = '', ...rest },
  ref,
) {
  const sizeClass = uiSize ? `w-full rounded-lg border bg-[var(--color-surface)] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] ${SIZE[uiSize]}` : '';
  const invalidClass = invalid
    ? 'border-[var(--color-danger)] focus-visible:ring-[var(--color-danger)]'
    : uiSize
      ? 'border-[var(--color-border)]'
      : '';
  const merged = [sizeClass, invalidClass, className].filter(Boolean).join(' ').trim();
  return (
    <input
      ref={ref}
      className={merged || undefined}
      aria-invalid={invalid || rest['aria-invalid'] || undefined}
      {...rest}
    />
  );
});

export default Input;
