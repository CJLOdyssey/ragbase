import { useState } from 'react';
import MobileModal, { ModalFooter } from '../shared/MobileModal';
import { Mail } from '@/components/icons/modules';
import type { AdminUserRole } from '@/data/admin_users';
import { AppInput } from '../common/app_input';
import { AppSelect } from '../common/app_select';
import { useTranslation } from 'react-i18next';
import { ROLE_META } from './userMeta';

export type InviteRole = AdminUserRole;

export interface InviteUserModalProps {
  submitting?: boolean;
  onClose: () => void;
  onInvite: (email: string, role: InviteRole, name?: string) => void;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROLE_OPTIONS: InviteRole[] = ['member', 'auditor', 'admin'];

export default function InviteUserModal({
  submitting = false,
  onClose,
  onInvite,
}: InviteUserModalProps) {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<InviteRole>('member');
  const [emailError, setEmailError] = useState<string | null>(null);

  const handleSubmit = () => {
    if (!email || !EMAIL_RE.test(email)) {
      setEmailError(t('admin.invite.emailInvalid'));
      return;
    }
    setEmailError(null);
    onInvite(email.trim(), role, name.trim() || undefined);
  };

  return (
    <MobileModal
      open
      onClose={onClose}
      mode="sheet"
      title={t('admin.invite.title')}
      width={460}
      footer={
        <ModalFooter
          cancelLabel={t('admin.invite.cancel')}
          confirmLabel={
            submitting ? t('admin.invite.creating') : t('admin.invite.send')
          }
          onCancel={onClose}
          onConfirm={handleSubmit}
          loading={submitting}
        />
      }
    >
      <div className="flex flex-col gap-4 py-1">
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="invite-email"
            className="text-xs font-medium text-[var(--color-text-secondary)]"
          >
            {t('admin.invite.emailLabel')}
          </label>
          <div className="relative">
            <Mail
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)]"
            />
            <AppInput
              id="invite-email"
              size="large"
              placeholder="user@example.com"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                if (emailError) setEmailError(null);
              }}
              invalid={Boolean(emailError)}
              className="!pl-9"
            />
          </div>
          {emailError ? (
            <span
              role="alert"
              className="text-xs text-[var(--color-danger)]"
            >
              {emailError}
            </span>
          ) : null}
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="invite-name"
            className="text-xs font-medium text-[var(--color-text-secondary)]"
          >
            {t('admin.invite.nameLabel')}
          </label>
          <AppInput
            id="invite-name"
            size="large"
            placeholder={t('admin.invite.namePlaceholder')}
            value={name}
            maxLength={64}
            onChange={(event) => setName(event.target.value)}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="invite-role"
            className="text-xs font-medium text-[var(--color-text-secondary)]"
          >
            {t('admin.invite.role')}
          </label>
          <AppSelect<InviteRole>
            id="invite-role"
            size="large"
            value={role}
            onChange={setRole}
            aria-label={t('admin.users.roleSelect')}
            options={ROLE_OPTIONS.map((option) => ({
              value: option,
              label: t(ROLE_META[option].labelKey),
            }))}
          />
          <span className="text-xs leading-5 text-[var(--color-text-muted)]">
            {t('admin.users.roleHint')}
          </span>
        </div>
      </div>
    </MobileModal>
  );
}
