import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Check } from '@/components/icons/modules';
import { Trans, useTranslation } from 'react-i18next';
import {
  CodeField,
  EmailField,
  ErrorBanner,
  PasswordField,
  SubmitButton,
} from './AuthFormParts';
import {
  checkPassword,
  passwordRuleFromError,
  passwordRuleKey,
} from '../../utils/passwordPolicy';
import UiButton from '@/ui/button';

interface Props {
  onSendCode: (email: string) => Promise<void>;
  onReset: (email: string, code: string, newPassword: string) => Promise<void>;
  onBack: () => void;
  error: string;
}

type Step = 'verify' | 'reset' | 'done';

interface FieldErrors {
  email?: string;
  code?: string;
  newPassword?: string;
  confirmPassword?: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const COOLDOWN_SECONDS = 60;

const linkButtonClass =
  'mx-auto mt-0 block rounded-[8px] bg-transparent px-[10px] py-[6px] text-[12.5px] text-[var(--color-text-secondary)] transition-colors hover:bg-white/[0.03] hover:text-[var(--color-accent-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]/35';

const primaryPillClass =
  'flex h-[48px] w-full items-center justify-center gap-[8px] rounded-[999px] border-none bg-[var(--color-accent-hover)] text-[15px] font-semibold text-white shadow-[0_8px_22px_rgba(79,70,229,0.24)] transition-[background-color,filter] duration-200 hover:brightness-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]/40 active:brightness-75';

export default function ForgotPasswordForm({
  onSendCode,
  onReset,
  onBack,
  error,
}: Props) {
  const { t } = useTranslation();
  const [step, setStep] = useState<Step>('verify');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [banner, setBanner] = useState('');
  const [status, setStatus] = useState('');
  const [sending, setSending] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [sent, setSent] = useState(false);
  const [visibleNew, setVisibleNew] = useState(false);
  const [visibleConfirm, setVisibleConfirm] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => {
      setCooldown((value) => Math.max(0, value - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  // 屏与屏之间切换时把焦点交还给当前屏的首个控件
  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;
    const target =
      step === 'done'
        ? root.querySelector<HTMLElement>('button')
        : root.querySelector<HTMLElement>('input');
    target?.focus({ preventScroll: true });
  }, [step]);

  function validateEmail(): boolean {
    const value = email.trim();
    const message = !value
      ? t('auth.enterEmail')
      : !EMAIL_RE.test(value)
        ? t('auth.invalidEmail')
        : '';
    setErrors((prev) => ({ ...prev, email: message || undefined }));
    return !message;
  }

  function validateCode(): boolean {
    const message = !code
      ? t('auth.enterCode')
      : !/^\d{6}$/.test(code)
        ? t('auth.invalidCode')
        : '';
    setErrors((prev) => ({ ...prev, code: message || undefined }));
    return !message;
  }

  function validateNewPassword(): boolean {
    const rule = checkPassword(newPassword);
    const message = !newPassword
      ? t('auth.enterNewPassword')
      : rule
        ? t(passwordRuleKey(rule))
        : '';
    setErrors((prev) => ({ ...prev, newPassword: message || undefined }));
    return !message;
  }

  function validateConfirm(): boolean {
    const message = !confirmPassword
      ? t('auth.confirmPasswordRequired')
      : confirmPassword !== newPassword
        ? t('auth.passwordMismatch')
        : '';
    setErrors((prev) => ({ ...prev, confirmPassword: message || undefined }));
    return !message;
  }

  async function handleSendCode() {
    if (cooldown > 0 || sending) return;
    if (!validateEmail()) {
      containerRef.current?.querySelector<HTMLElement>('#reset-email')?.focus();
      return;
    }
    setSending(true);
    setBanner('');
    try {
      await onSendCode(email.trim());
      setSent(true);
      setCooldown(COOLDOWN_SECONDS);
      setStatus(t('auth.codeSent'));
    } catch {
      setBanner(t('auth.sendFailed'));
    } finally {
      setSending(false);
    }
  }

  function handleNext(event: FormEvent) {
    event.preventDefault();
    setBanner('');
    const emailValid = validateEmail();
    const codeValid = validateCode();
    if (!emailValid) {
      containerRef.current?.querySelector<HTMLElement>('#reset-email')?.focus();
      return;
    }
    if (!codeValid) {
      containerRef.current?.querySelector<HTMLElement>('#reset-code')?.focus();
      return;
    }
    setStatus(t('auth.resetTargetAnnouncement', { email: email.trim() }));
    setStep('reset');
  }

  async function handleReset(event: FormEvent) {
    event.preventDefault();
    setBanner('');
    const passwordValid = validateNewPassword();
    const confirmValid = validateConfirm();
    if (!passwordValid) {
      containerRef.current
        ?.querySelector<HTMLElement>('#reset-new-password')
        ?.focus();
      return;
    }
    if (!confirmValid) {
      containerRef.current
        ?.querySelector<HTMLElement>('#reset-confirm-password')
        ?.focus();
      return;
    }

    setSubmitting(true);
    try {
      await onReset(email.trim(), code, newPassword);
      setStep('done');
      setStatus(t('auth.passwordResetDone'));
    } catch (err: unknown) {
      const message =
        (err as { message?: string })?.message || t('auth.resetFailed');
      const rule = passwordRuleFromError(err);
      // 验证码由服务端校验，相关失败回填到验证码字段
      if (rule) {
        setErrors((prev) => ({
          ...prev,
          newPassword: t(passwordRuleKey(rule)),
        }));
        containerRef.current
          ?.querySelector<HTMLElement>('#reset-new-password')
          ?.focus();
      } else if (/验证码|code/i.test(message)) {
        setErrors((prev) => ({ ...prev, code: message }));
      } else {
        setBanner(message);
      }
    } finally {
      setSubmitting(false);
    }
  }

  const bannerText = banner || error;

  if (step === 'done') {
    return (
      <div ref={containerRef} className="pb-[2px] pt-[10px] text-center">
        <p role="status" className="sr-only">
          {status}
        </p>
        <div
          aria-hidden="true"
          className="mx-auto mb-[16px] grid h-[54px] w-[54px] place-items-center rounded-full border border-[var(--color-success)]/25 bg-[var(--color-success)]/10 text-[var(--color-success)]"
        >
          <Check size={24} />
        </div>
        <h3 className="m-0 mb-[8px] text-[19px] font-[650] tracking-[-0.01em]">
          {t('auth.passwordResetDone')}
        </h3>
        <p className="m-0 mb-[21px] text-[13px] leading-[1.7] text-[var(--color-text-secondary)]">
          {t('auth.resetDoneDescription')}
        </p>
        <UiButton type="button" onClick={onBack} className={primaryPillClass}>
          {t('auth.backToLogin')}
        </UiButton>
      </div>
    );
  }

  if (step === 'reset') {
    return (
      <div ref={containerRef}>
        <p role="status" className="sr-only">
          {status}
        </p>
        <p className="mt-[8px] text-[13px] leading-[1.7] text-[var(--color-text-secondary)]">
          <Trans
            i18nKey="auth.resetTargetDescription"
            values={{ email: email.trim() }}
            components={{
              strong: (
                <strong className="break-all font-semibold text-[var(--color-text-primary)]" />
              ),
            }}
          />
        </p>
        <form
          onSubmit={handleReset}
          className="mt-[21px] grid gap-[13px]"
          noValidate
        >
          <div>
            <PasswordField
              id="reset-new-password"
              shape="pill"
              ariaLabel={t('auth.newPasswordPlaceholder')}
              autoComplete="new-password"
              placeholder={t('auth.newPasswordPlaceholder')}
              value={newPassword}
              onChange={(value) => {
                setNewPassword(value);
                setErrors((prev) => ({ ...prev, newPassword: undefined }));
              }}
              onBlur={validateNewPassword}
              visible={visibleNew}
              onToggleVisible={() => setVisibleNew((value) => !value)}
              showToggle={false}
              error={errors.newPassword}
            />
            <p className="mt-[6px] text-[11.5px] leading-[1.5] text-[var(--color-text-secondary)]">
              {t('auth.passwordRuleHint')}
            </p>
          </div>
          <PasswordField
            id="reset-confirm-password"
            shape="pill"
            ariaLabel={t('auth.confirmNewPasswordPlaceholder')}
            autoComplete="new-password"
            placeholder={t('auth.confirmNewPasswordPlaceholder')}
            value={confirmPassword}
            onChange={(value) => {
              setConfirmPassword(value);
              setErrors((prev) => ({ ...prev, confirmPassword: undefined }));
            }}
            onBlur={validateConfirm}
            visible={visibleConfirm}
            onToggleVisible={() => setVisibleConfirm((value) => !value)}
            showToggle={false}
            error={errors.confirmPassword}
          />
          {bannerText && <ErrorBanner message={bannerText} />}
          <SubmitButton
            submitting={submitting}
            label={
              submitting ? t('auth.resetting') : t('auth.resetPassword')
            }
            pill
          />
          <UiButton
            type="button"
            onClick={() => {
              setBanner('');
              setStep('verify');
            }}
            className={linkButtonClass}
          >
            {t('auth.back')}
          </UiButton>
        </form>
      </div>
    );
  }

  return (
    <div ref={containerRef}>
      <p role="status" className="sr-only">
        {status}
      </p>
      <p className="mt-[8px] text-[13px] leading-[1.7] text-[var(--color-text-secondary)]">
        {t('auth.resetDescription')}
      </p>
      <form
        onSubmit={handleNext}
        className="mt-[21px] grid gap-[13px]"
        noValidate
      >
        <EmailField
          id="reset-email"
          shape="pill"
          ariaLabel={t('auth.emailLabel')}
          value={email}
          onChange={(value) => {
            setEmail(value);
            setErrors((prev) => ({ ...prev, email: undefined }));
            setBanner('');
          }}
          onBlur={validateEmail}
          error={errors.email}
        />
        <CodeField
          id="reset-code"
          ariaLabel={t('auth.codePlaceholder')}
          inlineLayout
          value={code}
          onChange={(value) => {
            setCode(value);
            setErrors((prev) => ({ ...prev, code: undefined }));
          }}
          onBlur={validateCode}
          onSend={handleSendCode}
          cooldown={cooldown}
          sending={sending}
          sendLabel={sent ? t('auth.resend') : t('auth.sendResetCode')}
          cooldownText={(seconds) => t('auth.resendIn', { s: seconds })}
          error={errors.code}
        />
        {bannerText && <ErrorBanner message={bannerText} />}
        <SubmitButton submitting={false} label={t('auth.nextStep')} pill />
        <UiButton type="button" onClick={onBack} className={linkButtonClass}>
          {t('auth.backToLogin')}
        </UiButton>
      </form>
    </div>
  );
}
