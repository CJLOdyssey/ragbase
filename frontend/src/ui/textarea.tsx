import { forwardRef } from 'react';
import type { TextareaHTMLAttributes } from 'react';

export interface TextareaProps
  extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean;
  /** 传 true 时套用设计系统默认外观；存量迁移默认透明。 */
  styled?: boolean;
}

const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  function Textarea({ invalid, styled = false, className = '', ...rest }, ref) {
    const merged = [
      styled
        ? 'w-full rounded-lg border bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]'
        : '',
      invalid
        ? 'border-[var(--color-danger)] focus-visible:ring-[var(--color-danger)]'
        : styled
          ? 'border-[var(--color-border)]'
          : '',
      className,
    ]
      .filter(Boolean)
      .join(' ')
      .trim();
    return (
      <textarea
        ref={ref}
        className={merged || undefined}
        aria-invalid={invalid || undefined}
        {...rest}
      />
    );
  },
);

export default Textarea;
