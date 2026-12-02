import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from './AuthContext';
import {
  Agreement,
  CodeField,
  EmailField,
  ErrorBanner,
  FieldError,
  PasswordField,
  SubmitButton,
} from './AuthFormParts';
import { useVerificationCode } from './useVerificationCode';
import {
  checkPassword,
  passwordRuleFromError,
  passwordRuleKey,
} from '../../utils/passwordPolicy';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type RegisterErrors = {
  email?: string;
  password?: string;
  confirm?: string;
  code?: string;
  agreement?: string;
  form?: string;
};

export default function RegisterPanel() {
  const { t } = useTranslation();
  const { register, sendRegisterCode, closeLoginModal } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [code, setCode] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [errors, setErrors] = useState<RegisterErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const { cooldown, sending, sendCode } = useVerificationCode(sendRegisterCode);

  function validateEmail(value: string): string | undefined {
    if (!value) return t('auth.enterEmail');
    if (!EMAIL_RE.test(value)) return t('auth.invalidEmail');
    return undefined;
  }

  function validatePassword(value: string): string | undefined {
    if (!value) return t('auth.enterPassword');
    const rule = checkPassword(value);
    return rule ? t(passwordRuleKey(rule)) : undefined;
  }

  function validateConfirm(value: string): string | undefined {
    if (!value) return t('auth.confirmPasswordRequired');
    if (value !== password) return t('auth.passwordMismatch');
    return undefined;
  }

  function validateCode(value: string): string | undefined {
    if (!value) return t('auth.enterCode');
    return undefined;
  }

  function clearError(field: keyof RegisterErrors) {
    setErrors((prev) => ({ ...prev, [field]: undefined, form: undefined }));
  }

  async function handleSend() {
    if (!email) {
      setErrors((prev) => ({ ...prev, email: t('auth.enterEmailFirst') }));
      document.getElementById('register-email')?.focus();
      return;
    }

    clearError('email');
    try {
      await sendCode(email);
    } catch (err: unknown) {
      setErrors((prev) => ({
        ...prev,
        form: (err as { message?: string })?.message || t('auth.sendFailed'),
      }));
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();

    const nextErrors: RegisterErrors = {
      password: validatePassword(password),
      confirm: validateConfirm(confirmPassword),
      email: validateEmail(email),
      code: validateCode(code),
      agreement: agreed ? undefined : t('auth.agreeRequired'),
    };
    setErrors(nextErrors);

    const firstInvalid = (
      [
        ['password', 'register-password'],
        ['confirm', 'register-confirm'],
        ['email', 'register-email'],
        ['code', 'register-code'],
        ['agreement', 'agreement'],
      ] as const
    ).find(([key]) => nextErrors[key]);

    if (firstInvalid) {
      document.getElementById(firstInvalid[1])?.focus();
      return;
    }

    setSubmitting(true);
    try {
      await register(email, code, password);
      closeLoginModal();
    } catch (err: unknown) {
      const rule = passwordRuleFromError(err);
      if (rule) {
        const message = t(passwordRuleKey(rule));
        setErrors((prev) => ({ ...prev, password: message, form: undefined }));
        document.getElementById('register-password')?.focus();
      } else {
        setErrors((prev) => ({
          ...prev,
          form:
            (err as { message?: string })?.message || t('auth.registerFailed'),
        }));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      id="register-panel"
      role="tabpanel"
      aria-labelledby="auth-tab-register"
    >
      <form
        onSubmit={handleSubmit}
        className="space-y-[13px] animate-[authPanelIn_180ms_ease_both]"
        aria-busy={submitting}
      >
        {errors.form && <ErrorBanner message={errors.form} />}
        <EmailField
          id="register-email"
          value={email}
          onChange={(value) => {
            setEmail(value);
            clearError('email');
          }}
          onBlur={() =>
            setErrors((prev) => ({
              ...prev,
              email: validateEmail(email),
            }))
          }
          error={errors.email}
        />
        <PasswordField
          id="register-password"
          value={password}
          onChange={(value) => {
            setPassword(value);
            clearError('password');
          }}
          onBlur={() =>
            setErrors((prev) => ({
              ...prev,
              password: validatePassword(password),
            }))
          }
          placeholder={t('auth.passwordPlaceholder')}
          visible={showPassword}
          onToggleVisible={() => setShowPassword((v) => !v)}
          showToggle={false}
          error={errors.password}
        />
        <p className="text-[12px] leading-[1.5] text-[var(--color-text-secondary)]">
          {t('auth.passwordRuleHint')}
        </p>
        <PasswordField
          id="register-confirm"
          value={confirmPassword}
          onChange={(value) => {
            setConfirmPassword(value);
            clearError('confirm');
          }}
          onBlur={() => {
            if (!confirmPassword) return;
            setErrors((prev) => ({
              ...prev,
              confirm: validateConfirm(confirmPassword),
            }));
          }}
          placeholder={t('auth.confirmPasswordPlaceholder')}
          visible={showConfirm}
          onToggleVisible={() => setShowConfirm((v) => !v)}
          showToggle={false}
          error={errors.confirm}
        />
        <CodeField
          id="register-code"
          value={code}
          onChange={(value) => {
            setCode(value);
            clearError('code');
          }}
          onBlur={() =>
            setErrors((prev) => ({
              ...prev,
              code: validateCode(code),
            }))
          }
          onSend={handleSend}
          cooldown={cooldown}
          sending={sending}
          error={errors.code}
        />
        <Agreement
          checked={agreed}
          onChange={(checked) => {
            setAgreed(checked);
            clearError('agreement');
          }}
          errorId={errors.agreement ? 'agreement-error' : undefined}
        >
          {t('auth.agreementPrefix')}{' '}
          <a
            href="#"
            onClick={(event) => event.preventDefault()}
            className="whitespace-nowrap text-[var(--color-text-secondary)] underline underline-offset-2 transition-colors hover:text-[var(--color-accent-soft)]"
          >
            {t('auth.termsOfService')}
          </a>{' '}
          {t('auth.and')}{' '}
          <a
            href="#"
            onClick={(event) => event.preventDefault()}
            className="whitespace-nowrap text-[var(--color-text-secondary)] underline underline-offset-2 transition-colors hover:text-[var(--color-accent-soft)]"
          >
            {t('auth.privacyPolicy')}
          </a>
        </Agreement>
        <FieldError id="agreement-error" message={errors.agreement} />
        <SubmitButton submitting={submitting} label={t('auth.register')} />
      </form>
    </div>
  );
}
