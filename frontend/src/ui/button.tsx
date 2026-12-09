import { forwardRef } from 'react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'ghost'
  | 'danger'
  | 'link'
  | 'unstyled';
export type ControlSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ControlSize;
  loading?: boolean;
  iconOnly?: boolean;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
  fullWidth?: boolean;
}

const BASE =
  'inline-flex items-center justify-center gap-2 whitespace-nowrap font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

const SIZE: Record<ControlSize, string> = {
  sm: 'h-8 px-3 text-[13px] rounded-md',
  md: 'h-9 px-4 text-[13px] rounded-lg',
  lg: 'h-11 px-5 text-sm rounded-lg',
};

const VARIANT: Record<Exclude<ButtonVariant, 'unstyled'>, string> = {
  primary:
    'border-none bg-[var(--color-accent)] text-[var(--color-text-on-accent)] hover:bg-[var(--color-accent-hover)]',
  secondary:
    'border border-[var(--color-border)] bg-[var(--color-surface-raised)] text-[var(--color-text-primary)] hover:bg-[var(--color-surface-hover)]',
  ghost:
    'border-none bg-transparent text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-primary)]',
  danger:
    'border-none bg-[var(--color-danger-strong)] text-[var(--color-text-on-accent)] hover:brightness-110',
  link: 'border-none bg-transparent px-0 text-[var(--color-accent)] hover:text-[var(--color-accent-hover)]',
};

/**
 * 全站按钮原子。
 * - `variant="unstyled"` 是存量迁移用的透明壳：只接管标签，不覆盖既有 className。
 * - 新代码优先使用 primary / secondary / ghost / danger / link。
 */
const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'unstyled',
    size = 'md',
    loading = false,
    iconOnly = false,
    leadingIcon,
    trailingIcon,
    fullWidth = false,
    className = '',
    disabled,
    children,
    type,
    ...rest
  },
  ref,
) {
  const variantClass =
    variant === 'unstyled'
      ? ''
      : `${BASE} ${SIZE[size]} ${VARIANT[variant]}${iconOnly ? ' px-0 aspect-square' : ''}${fullWidth ? ' w-full' : ''}`;
  const merged = [variantClass, className].filter(Boolean).join(' ').trim();

  return (
    <button
      ref={ref}
      type={type}
      className={merged || undefined}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      aria-label={iconOnly ? rest['aria-label'] : rest['aria-label']}
      {...rest}
    >
      {leadingIcon}
      {children}
      {trailingIcon}
    </button>
  );
});

export default Button;
