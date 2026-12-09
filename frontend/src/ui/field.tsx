import type { ReactNode } from 'react';
import { useId } from 'react';

export interface FieldProps {
  label?: ReactNode;
  htmlFor?: string;
  required?: boolean;
  help?: ReactNode;
  error?: ReactNode;
  children: ReactNode;
  className?: string;
  labelClassName?: string;
}

/**
 * 表单字段壳：统一 label / required / help / error 的排版与可访问性文案。
 * 控件本身由调用方传入，便于 Input / Select / Textarea / 自定义控件复用。
 */
export default function Field({
  label,
  htmlFor,
  required = false,
  help,
  error,
  children,
  className = '',
  labelClassName = '',
}: FieldProps) {
  const autoId = useId();
  const helpId = `${autoId}-help`;
  const errorId = `${autoId}-error`;

  return (
    <div className={`flex flex-col gap-1.5 ${className}`.trim()}>
      {label ? (
        <label
          htmlFor={htmlFor}
          className={`text-[13px] font-medium text-[var(--color-text-secondary)] ${labelClassName}`.trim()}
        >
          {label}
          {required ? (
            <span className="ml-0.5 text-[var(--color-danger)]" aria-hidden>
              *
            </span>
          ) : null}
        </label>
      ) : null}
      {children}
      {error ? (
        <p id={errorId} role="alert" className="text-xs text-[var(--color-danger-strong)]">
          {error}
        </p>
      ) : help ? (
        <p id={helpId} className="text-xs text-[var(--color-text-muted)]">
          {help}
        </p>
      ) : null}
    </div>
  );
}
