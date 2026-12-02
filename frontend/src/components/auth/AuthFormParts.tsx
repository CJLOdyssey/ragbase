import { useId, type KeyboardEvent, type ReactNode } from 'react';
import { AlertCircle, Eye, EyeOff, Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { type AuthModalView } from './AuthContext';

/** 黄金比例圆角 13px，控件高 48px，主字号 15px。左右内边距由各字段显式给定。 */
const authInputClass =
  'h-[48px] w-full rounded-[13px] border border-[var(--color-border)] bg-[var(--color-surface-raised)] text-[15px] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] outline-none transition-[border-color,box-shadow,background-color] duration-[160ms] focus:border-[var(--color-accent)] focus:bg-[var(--color-surface-overlay)] focus:ring-[3px] focus:ring-[var(--color-accent)]/20 aria-[invalid=true]:border-red-500/70 aria-[invalid=true]:focus:ring-red-400/15 max-[640px]:text-[16px]';

export function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;

  return (
    <p
      id={id}
      role="alert"
      className="mt-[6px] flex items-start gap-[5px] text-[12px] leading-[1.5] text-red-400"
    >
      <AlertCircle size={13} className="mt-[2px] shrink-0" />
      <span>{message}</span>
    </p>
  );
}

export function EmailField({
  value,
  onChange,
  onBlur,
  error,
  id,
}: {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  error?: string;
  id?: string;
}) {
  const { t } = useTranslation();
  const autoId = useId();
  const inputId = id ?? autoId;

  return (
    <div data-field>
      <input
        id={inputId}
        type="email"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        placeholder={t('auth.emailPlaceholder')}
        autoComplete="email"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${inputId}-error` : undefined}
        className={`${authInputClass} px-[16px]`}
      />
      <FieldError id={`${inputId}-error`} message={error} />
    </div>
  );
}

interface PasswordFieldProps {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  placeholder: string;
  visible: boolean;
  onToggleVisible: () => void;
  error?: string;
  id?: string;
}

export function PasswordField({
  value,
  onChange,
  onBlur,
  placeholder,
  visible,
  onToggleVisible,
  error,
  id,
}: PasswordFieldProps) {
  const { t } = useTranslation();
  const autoId = useId();
  const inputId = id ?? autoId;

  return (
    <div data-field>
      <div className="relative">
        <input
          id={inputId}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onBlur}
          placeholder={placeholder}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${inputId}-error` : undefined}
          className={`${authInputClass} pl-[16px] pr-[48px]`}
        />
        <button
          type="button"
          onClick={onToggleVisible}
          aria-label={visible ? t('auth.hidePassword') : t('auth.showPassword')}
          aria-pressed={visible}
          className="absolute right-[5px] top-1/2 flex h-[38px] w-[38px] -translate-y-1/2 items-center justify-center rounded-[8px] bg-transparent text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]/30"
        >
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
      <FieldError id={`${inputId}-error`} message={error} />
    </div>
  );
}

interface CodeFieldProps {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  onSend: () => void;
  cooldown: number;
  sending: boolean;
  placeholder?: string;
  error?: string;
  id?: string;
}

export function CodeField({
  value,
  onChange,
  onBlur,
  onSend,
  cooldown,
  sending,
  placeholder,
  error,
  id,
}: CodeFieldProps) {
  const { t } = useTranslation();
  const autoId = useId();
  const inputId = id ?? autoId;

  return (
    <div data-field>
      <div className="flex gap-[13px] max-[380px]:flex-col">
        <input
          id={inputId}
          type="text"
          inputMode="numeric"
          value={value}
          onChange={(event) =>
            onChange(event.target.value.replace(/\D/g, '').slice(0, 6))
          }
          onBlur={onBlur}
          placeholder={placeholder ?? t('auth.codePlaceholder')}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${inputId}-error` : undefined}
          className={`${authInputClass} min-w-0 flex-1 px-[16px]`}
        />
        <button
          type="button"
          onClick={onSend}
          disabled={cooldown > 0 || sending}
          className="h-[48px] shrink-0 rounded-[13px] border border-[var(--color-border)] bg-[var(--color-surface-raised)] px-[16px] text-[14px] text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-surface-overlay)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]/30 disabled:cursor-not-allowed disabled:opacity-50 max-[380px]:w-full"
        >
          {cooldown > 0 ? `${cooldown}s` : t('auth.sendCode')}
        </button>
      </div>
      <FieldError id={`${inputId}-error`} message={error} />
    </div>
  );
}

export function ErrorBanner({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-[7px] rounded-[11px] border border-red-400/20 bg-red-400/10 px-[12px] py-[10px] text-[12.5px] leading-[1.5] text-red-300"
    >
      <AlertCircle size={14} className="mt-[1px] shrink-0" />
      <span>{message}</span>
    </div>
  );
}

interface AgreementProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
  errorId?: string;
}

export function Agreement({
  checked,
  onChange,
  children,
  errorId,
}: AgreementProps) {
  return (
    <label className="flex items-start gap-[8px] pt-[8px]">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        aria-describedby={errorId}
        className="mt-[2px] accent-[var(--color-accent)]"
      />
      <span className="text-[12px] leading-[1.6] text-[var(--color-text-secondary)]">
        {children}
      </span>
    </label>
  );
}

interface SubmitButtonProps {
  submitting: boolean;
  label: string;
}

export function SubmitButton({ submitting, label }: SubmitButtonProps) {
  return (
    <button
      type="submit"
      disabled={submitting}
      aria-busy={submitting}
      className="flex h-[48px] w-full items-center justify-center gap-[8px] rounded-[13px] border-none bg-[var(--color-accent-hover)] text-[15px] font-semibold text-white shadow-[0_8px_22px_rgba(79,70,229,0.24)] transition-[background-color,filter] duration-200 hover:brightness-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]/40 active:brightness-75 disabled:cursor-not-allowed disabled:opacity-50"
    >
      {submitting && <Loader2 size={18} className="animate-spin" />}
      {label}
    </button>
  );
}

interface AuthTabsProps {
  view: AuthModalView;
  onChange: (view: AuthModalView) => void;
  loginLabel: string;
  registerLabel: string;
}

export function AuthTabs({
  view,
  onChange,
  loginLabel,
  registerLabel,
}: AuthTabsProps) {
  const tabs = [
    { key: 'login' as const, label: loginLabel },
    { key: 'register' as const, label: registerLabel },
  ];

  function handleKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    event.preventDefault();

    let nextIndex = index;
    if (event.key === 'ArrowLeft')
      nextIndex = (index - 1 + tabs.length) % tabs.length;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length;
    if (event.key === 'Home') nextIndex = 0;
    if (event.key === 'End') nextIndex = tabs.length - 1;

    const buttons =
      event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
        '[role="tab"]',
      );
    buttons?.[nextIndex]?.focus();
    onChange(tabs[nextIndex].key);
  }

  return (
    <div
      role="tablist"
      aria-label={`${loginLabel} / ${registerLabel}`}
      className="flex rounded-[13px] bg-[var(--color-surface-raised)] p-[4px]"
    >
      {tabs.map((tab, index) => {
        const active = view === tab.key;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            id={`auth-tab-${tab.key}`}
            aria-selected={active}
            aria-controls={`${tab.key}-panel`}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(tab.key)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={`flex h-[38px] flex-1 items-center justify-center rounded-[9px] border-none text-[14px] transition-[background-color,color,font-weight] duration-[180ms] hover:text-[var(--color-text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-accent-soft)] ${
              active
                ? 'text-[var(--color-text-primary)]'
                : 'text-[var(--color-text-secondary)]'
            }`}
            style={{
              background: active
                ? 'var(--color-surface-overlay)'
                : 'transparent',
              fontWeight: active ? 600 : 400,
            }}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
