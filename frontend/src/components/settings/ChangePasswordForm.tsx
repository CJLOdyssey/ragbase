import { useState, type FormEvent } from 'react';
import {
  ErrorBanner,
  PasswordField,
  SubmitButton,
  SuccessBanner,
} from '../auth/AuthFormParts';
import { changePassword } from '@/data/auth';
import { useTranslation } from 'react-i18next';
import {
  checkPassword,
  passwordRuleFromError,
  passwordRuleKey,
} from '../../utils/passwordPolicy';
import { useToast } from '../../utils/useToast';

interface FieldErrors {
  oldPassword?: string;
  newPassword?: string;
  confirmPassword?: string;
}

const labelClass = 'text-sm font-medium text-[var(--color-text-primary)]';

interface ChangePasswordFormProps {
  /**
   * 改密成功回调。后端会吊销全部 refresh token，当前会话已失效，
   * 由调用方关闭设置弹窗并主动登出，而不是停在「看起来还登录着」的状态。
   */
  onSuccess?: () => void;
}

export default function ChangePasswordForm({
  onSuccess,
}: ChangePasswordFormProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [success, setSuccess] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [visibleOld, setVisibleOld] = useState(false);
  const [visibleNew, setVisibleNew] = useState(false);
  const [visibleConfirm, setVisibleConfirm] = useState(false);

  function clearSuccess() {
    if (success) setSuccess('');
  }

  function validateNewPassword(): string {
    if (!newPassword) return t('auth.enterNewPassword');
    const rule = checkPassword(newPassword);
    if (rule) return t(passwordRuleKey(rule));
    if (newPassword === oldPassword) {
      return t('settings.changePassword.sameAsCurrent');
    }
    return '';
  }

  function validateConfirmPassword(): string {
    if (!confirmPassword) return t('auth.confirmPasswordRequired');
    if (confirmPassword !== newPassword) return t('auth.passwordMismatch');
    return '';
  }

  function handleNewBlur() {
    setErrors((prev) => ({
      ...prev,
      newPassword: validateNewPassword() || undefined,
    }));
  }

  function handleConfirmBlur() {
    setErrors((prev) => ({
      ...prev,
      confirmPassword: validateConfirmPassword() || undefined,
    }));
  }

  function handleSubmitError(err: unknown) {
    const message =
      err && typeof err === 'object' && 'message' in err
        ? String((err as { message: unknown }).message)
        : t('settings.changePassword.failed');
    const rule = passwordRuleFromError(err);
    if (rule) {
      setErrors({ newPassword: t(passwordRuleKey(rule)) });
      document.getElementById('change-new-password')?.focus();
      return;
    }
    if ((err as { status?: number })?.status === 401) {
      setErrors({ oldPassword: message });
      return;
    }
    setFormError(message);
    toast(message, 'error');
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    clearSuccess();
    setFormError('');

    const oldError = oldPassword ? '' : t('auth.enterPassword');
    const newError = validateNewPassword();
    const confirmError = validateConfirmPassword();
    setErrors({
      oldPassword: oldError || undefined,
      newPassword: newError || undefined,
      confirmPassword: confirmError || undefined,
    });
    if (oldError || newError || confirmError) return;

    setSubmitting(true);
    try {
      await changePassword(oldPassword, newPassword);
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setErrors({});
      setSuccess(t('settings.changePassword.success'));
      toast(t('settings.changePassword.success'), 'success');
      // 会话已在服务端吊销：交给调用方关闭弹窗并登出，避免下个请求才被 401 踢出。
      onSuccess?.();
    } catch (err: unknown) {
      handleSubmitError(err);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex max-w-[420px] flex-col gap-[10px]"
      noValidate
    >
      <p className="m-0 text-[12.5px] leading-[1.7] text-[var(--color-text-secondary)]">
        {t('settings.changePassword.description')}
      </p>

      {formError && <ErrorBanner message={formError} />}
      {success && <SuccessBanner message={success} />}

      <div className="flex flex-col gap-[4px]">
        <label htmlFor="change-old-password" className={labelClass}>
          {t('settings.changePassword.oldPassword')}
        </label>
        <PasswordField
          id="change-old-password"
          autoComplete="current-password"
          placeholder={t('settings.changePassword.oldPassword')}
          value={oldPassword}
          onChange={(value) => {
            setOldPassword(value);
            setErrors((prev) => ({ ...prev, oldPassword: undefined }));
            setFormError('');
            clearSuccess();
          }}
          visible={visibleOld}
          onToggleVisible={() => setVisibleOld((value) => !value)}
          error={errors.oldPassword}
        />
      </div>

      <div className="flex flex-col gap-[4px]">
        <label htmlFor="change-new-password" className={labelClass}>
          {t('settings.changePassword.newPassword')}
        </label>
        <PasswordField
          id="change-new-password"
          autoComplete="new-password"
          placeholder={t('settings.changePassword.newPassword')}
          value={newPassword}
          onChange={(value) => {
            setNewPassword(value);
            setErrors((prev) => ({ ...prev, newPassword: undefined }));
            setFormError('');
            clearSuccess();
          }}
          onBlur={handleNewBlur}
          visible={visibleNew}
          onToggleVisible={() => setVisibleNew((value) => !value)}
          error={errors.newPassword}
        />
        <p className="text-[11.5px] leading-[1.5] text-[var(--color-text-secondary)]">
          {t('auth.passwordRuleHint')}
        </p>
      </div>

      <div className="flex flex-col gap-[4px]">
        <label htmlFor="change-confirm-password" className={labelClass}>
          {t('settings.changePassword.confirmPassword')}
        </label>
        <PasswordField
          id="change-confirm-password"
          autoComplete="new-password"
          placeholder={t('settings.changePassword.confirmPassword')}
          value={confirmPassword}
          onChange={(value) => {
            setConfirmPassword(value);
            setErrors((prev) => ({ ...prev, confirmPassword: undefined }));
            setFormError('');
            clearSuccess();
          }}
          onBlur={handleConfirmBlur}
          visible={visibleConfirm}
          onToggleVisible={() => setVisibleConfirm((value) => !value)}
          error={errors.confirmPassword}
        />
      </div>

      <SubmitButton
        submitting={submitting}
        label={
          submitting
            ? t('settings.changePassword.submitting')
            : t('settings.changePassword.submit')
        }
      />
    </form>
  );
}
