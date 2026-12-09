import { useId, type KeyboardEvent, type ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2 } from '@/components/icons/modules';
import { useTranslation } from 'react-i18next';
import { type AuthModalView } from './AuthContext';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';

/** 控件高 48px，主字号 15px；圆角由形状参数决定。左右内边距由各字段显式给定。 */
const authInputBase =
  'h-[48px] w-full border border-[var(--color-border)] bg-[var(--color-surface-raised)] text-[15px] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-dim)] outline-none transition-[border-color,box-shadow,background-color] duration-[160ms] focus:border-[var(--color-accent)] focus:bg-[var(--color-surface-overlay)] focus:ring-[3px] focus:ring-[var(--color-accent)]/20 aria-[invalid=true]:border-red-500/70 aria-[invalid=true]:focus:ring-red-400/15 max-[640px]:text-[16px]';

type FieldShape = 'rounded' | 'pill';

function inputShapeClass(shape: FieldShape = 'rounded') {
  return shape === 'pill' ? 'rounded-[999px]' : 'rounded-[13px]';
}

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
  shape = 'rounded',
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  error?: string;
  id?: string;
  shape?: FieldShape;
  ariaLabel?: string;
}) {
  const { t } = useTranslation();
  const autoId = useId();
  const inputId = id ?? autoId;

  return (
    <div data-field>
      <UiInput
        id={inputId}
        type="email"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        placeholder={t('auth.emailPlaceholder')}
        autoComplete="email"
        aria-label={ariaLabel}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${inputId}-error` : undefined}
        className={`${authInputBase} ${inputShapeClass(shape)} px-[16px]`}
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
  shape?: FieldShape;
  ariaLabel?: string;
  autoComplete?: string;
  /** 是否渲染显隐切换按钮 */
  showToggle?: boolean;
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
  shape = 'rounded',
  ariaLabel,
  autoComplete,
  showToggle = true,
}: PasswordFieldProps) {
  const { t } = useTranslation();
  const autoId = useId();
  const inputId = id ?? autoId;

  return (
    <div data-field>
      <div className="relative">
        <UiInput
          id={inputId}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onBlur}
          placeholder={placeholder}
          autoComplete={autoComplete}
          aria-label={ariaLabel}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${inputId}-error` : undefined}
          className={`${authInputBase} ${inputShapeClass(shape)} pl-[16px] ${
            showToggle ? 'pr-[48px]' : 'pr-[16px]'
          }`}
        />
        {showToggle && (
          <UiButton
            type="button"
            onClick={onToggleVisible}
            aria-label={
              visible ? t('auth.hidePassword') : t('auth.showPassword')
            }
            aria-pressed={visible}
            className="absolute right-[5px] top-1/2 flex h-[38px] w-[38px] -translate-y-1/2 items-center justify-center rounded-[8px] bg-transparent text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]/30"
          >
            {visible ? <EyeOff size={18} /> : <Eye size={18} />}
          </UiButton>
        )}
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
  ariaLabel?: string;
  /** 发送按钮内联在输入框右侧，整体呈胶囊形态 */
  inlineLayout?: boolean;
  sendLabel?: string;
  cooldownText?: (seconds: number) => string;
}

function sendText(
  t: (key: string) => string,
  sending: boolean,
  cooldown: number,
  sendLabel?: string,
  cooldownText?: (seconds: number) => string,
) {
  if (sending) return t('auth.sending');
  if (cooldown > 0) return cooldownText ? cooldownText(cooldown) : `${cooldown}s`;
  return sendLabel ?? t('auth.sendCode');
}

function InlineCodeField({
  value,
  onChange,
  onBlur,
  onSend,
  cooldown,
  sending,
  placeholder,
  error,
  id,
  ariaLabel,
  sendLabel,
  cooldownText,
}: CodeFieldProps) {
  const { t } = useTranslation();
  const autoId = useId();
  const inputId = id ?? autoId;

  return (
    <div data-field>
      <div
        className={`flex h-[48px] items-center rounded-[999px] border bg-[var(--color-surface-raised)] pl-[16px] pr-[6px] transition-[border-color,box-shadow] duration-[160ms] focus-within:border-[var(--color-accent)] focus-within:ring-[3px] focus-within:ring-[var(--color-accent)]/20 ${
          error ? 'border-red-500/70' : 'border-[var(--color-border)]'
        }`}
      >
        <UiInput
          id={inputId}
          type="text"
          inputMode="numeric"
          value={value}
          onChange={(event) =>
            onChange(event.target.value.replace(/\D/g, '').slice(0, 6))
          }
          onBlur={onBlur}
          placeholder={placeholder ?? t('auth.codePlaceholder')}
          autoComplete="one-time-code"
          aria-label={ariaLabel}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${inputId}-error` : undefined}
          className="h-full min-w-0 flex-1 bg-transparent text-[15px] tracking-[0.06em] text-[var(--color-text-primary)] outline-none placeholder:tracking-normal placeholder:text-[var(--color-text-dim)] max-[640px]:text-[16px]"
        />
        <span
          aria-hidden="true"
          className="mx-[6px] h-[20px] w-px shrink-0 bg-[var(--color-border)]"
        />
        <UiButton
          type="button"
          onClick={onSend}
          disabled={cooldown > 0 || sending}
          className="h-[36px] shrink-0 whitespace-nowrap rounded-[999px] px-[10px] text-[13px] font-medium text-[var(--color-accent-soft)] transition-colors hover:bg-[var(--color-accent)]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]/40 disabled:cursor-not-allowed disabled:text-[var(--color-text-muted)]"
        >
          {sendText(t, sending, cooldown, sendLabel, cooldownText)}
        </UiButton>
      </div>
      <FieldError id={`${inputId}-error`} message={error} />
    </div>
  );
}

function DefaultCodeField({
  value,
  onChange,
  onBlur,
  onSend,
  cooldown,
  sending,
  placeholder,
  error,
  id,
  ariaLabel,
  sendLabel,
  cooldownText,
}: CodeFieldProps) {
  const { t } = useTranslation();
  const autoId = useId();
  const inputId = id ?? autoId;

  return (
    <div data-field>
      <div className="flex gap-[13px] max-[380px]:flex-col">
        <UiInput
          id={inputId}
          type="text"
          inputMode="numeric"
          value={value}
          onChange={(event) =>
            onChange(event.target.value.replace(/\D/g, '').slice(0, 6))
          }
          onBlur={onBlur}
          placeholder={placeholder ?? t('auth.codePlaceholder')}
          aria-label={ariaLabel}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${inputId}-error` : undefined}
          className={`${authInputBase} min-w-0 flex-1 rounded-[13px] px-[16px]`}
        />
        <UiButton
          type="button"
          onClick={onSend}
          disabled={cooldown > 0 || sending}
          className="h-[48px] shrink-0 rounded-[13px] border border-[var(--color-border)] bg-[var(--color-surface-raised)] px-[16px] text-[14px] text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-surface-overlay)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]/30 disabled:cursor-not-allowed disabled:opacity-50 max-[380px]:w-full"
        >
          {sendText(t, sending, cooldown, sendLabel, cooldownText)}
        </UiButton>
      </div>
      <FieldError id={`${inputId}-error`} message={error} />
    </div>
  );
}

export function CodeField(props: CodeFieldProps) {
  return props.inlineLayout ? (
    <InlineCodeField {...props} />
  ) : (
    <DefaultCodeField {...props} />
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

export function SuccessBanner({
  message,
  id,
}: {
  message: string;
  id?: string;
}) {
  return (
    <div
      id={id}
      role="status"
      tabIndex={-1}
      className="flex items-start gap-[7px] rounded-[11px] border border-[var(--color-success)]/20 bg-[var(--color-success)]/10 px-[12px] py-[10px] text-[12.5px] leading-[1.5] text-[var(--color-success)] outline-none"
    >
      <CheckCircle2 size={14} className="mt-[1px] shrink-0" />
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
      <UiInput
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
  pill?: boolean;
}

export function SubmitButton({
  submitting,
  label,
  pill = false,
}: SubmitButtonProps) {
  return (
    <UiButton
      type="submit"
      disabled={submitting}
      aria-busy={submitting}
      className={`flex h-[48px] w-full items-center justify-center gap-[8px] border-none bg-[var(--color-accent-hover)] text-[15px] font-semibold text-white shadow-[0_8px_22px_rgba(79,70,229,0.24)] transition-[background-color,filter] duration-200 hover:brightness-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]/40 active:brightness-75 disabled:cursor-not-allowed disabled:opacity-50 ${
        pill ? 'rounded-[999px]' : 'rounded-[13px]'
      }`}
    >
      {submitting && <Loader2 size={18} className="animate-spin" />}
      {label}
    </UiButton>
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
          <UiButton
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
          </UiButton>
        );
      })}
    </div>
  );
}
