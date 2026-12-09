import type { ButtonHTMLAttributes, ReactNode } from 'react';

export interface SwitchProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onChange' | 'role'> {
  checked: boolean;
  onCheckedChange?: (checked: boolean) => void;
  label?: ReactNode;
  size?: 'sm' | 'md';
}

/**
 * 开关原子：44×24 触达区 + focus-visible 焦点环 + role="switch"。
 */
export default function Switch({
  checked,
  onCheckedChange,
  label,
  size = 'md',
  disabled,
  className = '',
  onClick,
  ...rest
}: SwitchProps) {
  const track = size === 'sm' ? 'h-5 w-9' : 'h-6 w-11';
  const knob = size === 'sm' ? 'h-4 w-4' : 'h-5 w-5';
  const translate = size === 'sm' ? 'translate-x-4' : 'translate-x-5';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={typeof label === 'string' ? label : rest['aria-label']}
      disabled={disabled}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) onCheckedChange?.(!checked);
      }}
      className={`relative inline-flex ${track} shrink-0 cursor-pointer items-center rounded-full border-none p-0.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${
        checked
          ? 'bg-[var(--color-accent)]'
          : 'bg-[var(--color-border-strong)]'
      } ${className}`.trim()}
      {...rest}
    >
      <span
        aria-hidden
        className={`${knob} rounded-full bg-white shadow-sm transition-transform ${
          checked ? translate : 'translate-x-0'
        }`}
      />
    </button>
  );
}
