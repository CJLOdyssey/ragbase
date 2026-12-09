import { Modal } from 'antd';
import { X } from '@/components/icons/modules';
import { useTranslation } from 'react-i18next';
import { useAuth } from './AuthContext';
import { AuthTabs } from './AuthFormParts';
import ForgotPasswordForm from './ForgotPasswordForm';
import LoginPanel from './LoginPanel';
import RegisterPanel from './RegisterPanel';
import { useAuthDialog } from './useAuthDialog';
import UiButton from '@/ui/button';

interface Props {
  onClose: () => void;
}

/**
 * 认证弹窗：登录/注册 520px、忘记/重置 460px，单栏、φ 间距级数（8 / 13 / 21 / 34 / 55）、
 * 外壳圆角统一 20px，控件高 48，主字号 15 / 辅助 12。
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
  const contentRef = useAuthDialog(view);

  const isReset = view === 'forgot' || view === 'reset';
  const isRegister = view === 'register';
  const accessibleTitle = isReset
    ? t('auth.resetPassword')
    : isRegister
      ? t('auth.registerTitle')
      : t('auth.loginTitle');

  return (
    <Modal
      open
      onCancel={onClose}
      footer={null}
      closable={false}
      centered
      width={isReset ? 460 : 520}
      className="auth-modal"
      classNames={{ header: 'sr-only' }}
      title={<span id="auth-modal-title">{accessibleTitle}</span>}
      styles={{
        container: {
          display: 'flex',
          flexDirection: 'column',
          maxHeight: '94dvh',
          padding: 0,
          overflow: 'hidden',
          borderRadius: 20,
          border: '1px solid var(--color-border-subtle)',
          background: 'var(--color-surface-elevated)',
          boxShadow: '0 32px 80px rgba(0, 0, 0, 0.55)',
        },
        body: {
          display: 'flex',
          flexDirection: 'column',
          minHeight: 0,
          padding: 0,
          overflow: 'hidden',
        },
        mask: {
          background: 'var(--color-overlay)',
          backdropFilter: 'blur(6px)',
        },
      }}
      mask={{ closable: true }}
      afterOpenChange={(open) => {
        if (!open) return;
        contentRef.current
          ?.querySelector<HTMLElement>('[data-autofocus], input:not([disabled])')
          ?.focus();
      }}
    >
      <div
        ref={contentRef}
        className="relative flex max-h-[94dvh] w-full flex-col overflow-hidden"
      >
        {isReset ? (
          <>
            <UiButton
              className="absolute right-[12px] top-[12px] z-[2] flex h-[36px] w-[36px] items-center justify-center rounded-[8px] bg-transparent text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]/40"
              onClick={onClose}
              aria-label={t('common.close')}
            >
              <X size={18} />
            </UiButton>
            <div className="min-h-0 overflow-y-auto px-[34px] pb-[30px] pt-[30px] [scrollbar-width:thin] max-[640px]:px-[21px] max-[640px]:pb-[24px] max-[640px]:pt-[26px]">
              <h3 className="m-0 pr-[40px] text-left text-[20px] font-[650] leading-[1.4] tracking-[-0.01em] text-[var(--color-text-primary)]">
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
          </>
        ) : (
          <>
            <div className="pointer-events-none absolute right-[-55px] top-[-89px] h-[210px] w-[340px] rounded-full bg-[var(--color-accent)]/[0.09] blur-[89px]" />

            <div className="relative flex-shrink-0 px-[34px] pb-[21px] pt-[34px] max-[640px]:px-[21px] max-[640px]:pb-[18px] max-[640px]:pt-[24px]">
              <div className="flex items-center justify-between">
                <span className="brand-wordmark text-[30px] leading-[1.2] text-[var(--color-text-primary)]">
                  RagBase
                </span>
                <UiButton
                  className="flex items-center justify-center rounded-[8px] bg-transparent p-[8px] text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-primary)]"
                  onClick={onClose}
                  aria-label={t('common.close')}
                >
                  <X size={18} />
                </UiButton>
              </div>

              <h2 className="mt-[16px] text-[20px] font-[650] leading-[1.3] tracking-[-0.01em] text-[var(--color-text-primary)] max-[640px]:mt-[14px] max-[640px]:text-[19px]">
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

            <div className="relative min-h-0 flex-1 overflow-y-auto px-[34px] pb-[30px] [scrollbar-width:thin] max-[640px]:px-[21px] max-[640px]:pb-[24px]">
              {isRegister ? <RegisterPanel /> : <LoginPanel />}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
