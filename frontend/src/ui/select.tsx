import { forwardRef } from 'react';
import type { SelectHTMLAttributes } from 'react';

export type SelectSize = 'sm' | 'md' | 'lg';

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  uiSize?: SelectSize;
  invalid?: boolean;
}

const SIZE: Record<SelectSize, string> = {
  sm: 'h-8 pl-2.5 pr-8 text-[13px]',
  md: 'h-9 pl-3 pr-9 text-sm',
  lg: 'h-11 pl-3.5 pr-10 text-sm',
};

const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { uiSize, invalid, className = '', ...rest },
  ref,
) {
  const sizeClass = uiSize
    ? `w-full appearance-none rounded-lg border bg-[var(--color-surface)] text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] ${SIZE[uiSize]}`
    : '';
  const invalidClass = invalid
    ? 'border-[var(--color-danger)] focus-visible:ring-[var(--color-danger)]'
    : uiSize
      ? 'border-[var(--color-border)]'
      : '';
  const merged = [sizeClass, invalidClass, className].filter(Boolean).join(' ').trim();
  return <select ref={ref} className={merged || undefined} {...rest} />;
});

export default Select;
