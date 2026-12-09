import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from './AuthContext';
import {
  EmailField,
  ErrorBanner,
  PasswordField,
  SubmitButton,
} from './AuthFormParts';
import UiButton from '@/ui/button';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type LoginErrors = {
  email?: string;
  password?: string;
  form?: string;
};

export default function LoginPanel() {
  const { t } = useTranslation();
  const { login, closeLoginModal, setLoginModalView } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<LoginErrors>({});
  const [submitting, setSubmitting] = useState(false);

  function validateEmail(value: string): string | undefined {
    if (!value) return t('auth.enterEmail');
    if (!EMAIL_RE.test(value)) return t('auth.invalidEmail');
    return undefined;
  }

  function validatePassword(value: string): string | undefined {
    if (!value) return t('auth.enterPassword');
    return undefined;
  }

  function clearError(field: keyof LoginErrors) {
    setErrors((prev) => ({ ...prev, [field]: undefined, form: undefined }));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();

    const nextErrors: LoginErrors = {
      email: validateEmail(email),
      password: validatePassword(password),
    };
    setErrors(nextErrors);

    if (nextErrors.email) {
      document.getElementById('login-email')?.focus();
      return;
    }
    if (nextErrors.password) {
      document.getElementById('login-password')?.focus();
      return;
    }

    setSubmitting(true);
    try {
      await login(email, password);
      closeLoginModal();
    } catch (err: unknown) {
      setErrors((prev) => ({
        ...prev,
        form: (err as { message?: string })?.message || t('auth.loginFailed'),
      }));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div id="login-panel" role="tabpanel" aria-labelledby="auth-tab-login">
      <form
        onSubmit={handleSubmit}
        className="space-y-[13px] animate-[authPanelIn_180ms_ease_both]"
        aria-busy={submitting}
      >
        {errors.form && <ErrorBanner message={errors.form} />}
        <EmailField
          id="login-email"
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
          id="login-password"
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
          error={errors.password}
        />
        <div className="text-right">
          <UiButton
            type="button"
            onClick={() => setLoginModalView('forgot')}
            className="bg-transparent text-[12px] text-[var(--color-text-secondary)] transition-colors hover:text-[var(--color-accent)]"
          >
            {t('auth.forgotPassword')}
          </UiButton>
        </div>
        <SubmitButton submitting={submitting} label={t('auth.login')} />
        <p className="text-center text-[11.5px] leading-[1.7] text-[var(--color-text-secondary)]">
          {t('auth.loginLegalPrefix')}{' '}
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
        </p>
      </form>
    </div>
  );
}
