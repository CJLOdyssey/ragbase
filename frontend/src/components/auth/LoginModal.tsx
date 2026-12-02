import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from './AuthContext';
import { AuthTabs } from './AuthFormParts';
import ForgotPasswordForm from './ForgotPasswordForm';
import LoginPanel from './LoginPanel';
import RegisterPanel from './RegisterPanel';
import { useAuthDialog } from './useAuthDialog';

interface Props {
  onClose: () => void;
}

/**
 * 认证弹窗：520px 单栏、φ 间距级数（8 / 13 / 21 / 34 / 55）、
 * 圆角 8 / 13 / 21，控件高 48，主字号 15 / 辅助 12。
 * 登录、注册共用同一外壳，仅内容与标题切换，宽度零跳变。
 */
export default function LoginModal({ onClose }: Props) {
  const { t } = useTranslation();
  const {
    loginModalView: view,
    forgotPassword,
    resetPassword,
    setLoginModalView: setView,
  } = useAuth();
  const dialogRef = useAuthDialog(onClose, view);

  if (view === 'forgot' || view === 'reset') {
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--color-overlay)] p-[21px] backdrop-blur-[4px] max-[640px]:p-[12px]"
        onClick={onClose}
      >
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="auth-reset-title"
          tabIndex={-1}
          className="relative flex max-h-[92vh] w-full max-w-[460px] flex-col overflow-hidden rounded-[21px] bg-[var(--color-surface-elevated)] ring-1 ring-[var(--color-border-subtle)] shadow-[0_24px_70px_rgba(0,0,0,0.46)] outline-none max-[640px]:rounded-[18px]"
          style={{
            maxHeight: '92dvh',
            animation: 'authModalIn 240ms cubic-bezier(0.22, 1, 0.36, 1) both',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            className="absolute right-[12px] top-[12px] z-[2] flex h-[36px] w-[36px] items-center justify-center rounded-[8px] bg-transparent text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]/40"
            onClick={onClose}
            aria-label={t('common.close')}
          >
            <X size={18} />
          </button>
          <div className="min-h-0 overflow-y-auto px-[34px] pb-[30px] pt-[30px] [scrollbar-width:thin] max-[640px]:px-[21px] max-[640px]:pb-[24px] max-[640px]:pt-[26px]">
            <h3
              id="auth-reset-title"
              className="m-0 pr-[40px] text-left text-[20px] font-[650] leading-[1.4] tracking-[-0.01em] text-[var(--color-text-primary)]"
            >
              {t('auth.resetPassword')}
            </h3>
            <ForgotPasswordForm
              onSendCode={async (email) => {
                await forgotPassword(email);
              }}
              onReset={async (email, code, newPassword) => {
                await resetPassword(email, code, newPassword);
              }}
              onBack={() => setView('login')}
              error=""
            />
          </div>
        </div>
      </div>
    );
  }

  const isRegister = view === 'register';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--color-overlay)] p-[21px] backdrop-blur-[6px] backdrop-saturate-[.85] max-[640px]:p-[12px]"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        tabIndex={-1}
        className="relative flex max-h-[94vh] w-full max-w-[520px] flex-col overflow-hidden rounded-[21px] bg-[var(--color-surface-elevated)] ring-1 ring-[var(--color-border-subtle)] shadow-[0_32px_80px_rgba(0,0,0,0.55)] outline-none max-[640px]:rounded-[18px]"
        onClick={(e) => e.stopPropagation()}
        style={{
          animation: 'authModalIn 240ms cubic-bezier(0.22, 1, 0.36, 1) both',
          maxHeight: '94dvh',
        }}
      >
        <div className="pointer-events-none absolute right-[-55px] top-[-89px] h-[210px] w-[340px] rounded-full bg-[var(--color-accent)]/[0.09] blur-[89px]" />

        <div className="relative flex-shrink-0 px-[34px] pb-[21px] pt-[34px] max-[640px]:px-[21px] max-[640px]:pb-[18px] max-[640px]:pt-[24px]">
          <div className="flex items-center justify-between">
            <span className="brand-wordmark text-[30px] leading-[1.2] text-[var(--color-text-primary)]">
              RagBase
            </span>
            <button
              className="flex items-center justify-center rounded-[8px] bg-transparent p-[8px] text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-primary)]"
              onClick={onClose}
              aria-label={t('common.close')}
            >
              <X size={18} />
            </button>
          </div>

          <h2
            id="auth-modal-title"
            className="mt-[16px] text-[20px] font-[650] leading-[1.3] tracking-[-0.01em] text-[var(--color-text-primary)] max-[640px]:mt-[14px] max-[640px]:text-[19px]"
          >
            {isRegister ? t('auth.registerTitle') : t('auth.loginTitle')}
          </h2>

          <div className="mt-[18px] max-[640px]:mt-[16px]">
            <AuthTabs
              view={isRegister ? 'register' : 'login'}
              onChange={setView}
              loginLabel={t('auth.login')}
              registerLabel={t('auth.register')}
            />
          </div>
        </div>

        <div className="relative min-h-0 flex-1 overflow-y-auto px-[34px] pb-[30px] max-[640px]:px-[21px] max-[640px]:pb-[24px] [scrollbar-width:thin]">
          {isRegister ? <RegisterPanel /> : <LoginPanel />}
        </div>
      </div>
    </div>
  );
}
