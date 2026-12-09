import { useState } from 'react';
import MobileModal from '../shared/MobileModal';
import { Copy, KeyRound } from '@/components/icons/modules';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';
import { useTranslation } from 'react-i18next';
import { useToast } from '../../utils/useToast';

export interface TempPasswordModalProps {
  title: string;
  email: string;
  password: string;
  onClose: () => void;
}

/**
 * 一次性凭证弹窗 —— 创建账号 / 重置密码后展示临时密码。
 *
 * 后端只在响应里返回一次明文；弹窗明确提示「仅显示一次」，
 * 并提供复制按钮，避免管理员关掉后再也拿不到。
 */
export default function TempPasswordModal({
  title,
  email,
  password,
  onClose,
}: TempPasswordModalProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
      toast(t('admin.credentials.copied'), 'success');
    } catch {
      toast(t('admin.credentials.copyFailed'), 'error');
    }
  };

  return (
    <MobileModal
      open
      mode="sheet"
      onClose={onClose}
      title={title}
      width={460}
      footer={
        <UiButton variant="primary" onClick={onClose}>
          {t('admin.credentials.close')}
        </UiButton>
      }
    >
      <div className="flex flex-col gap-4 py-1">
        <div className="flex items-start gap-2 rounded-lg border border-[color-mix(in_srgb,var(--color-accent)_25%,transparent)] bg-[color-mix(in_srgb,var(--color-accent)_8%,transparent)] px-3 py-2.5">
          <KeyRound
            size={15}
            className="mt-0.5 shrink-0 text-[var(--color-accent)]"
          />
          <span className="text-[12.5px] leading-5 text-[var(--color-text-secondary)]">
            {t('admin.credentials.hint')}
          </span>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-[12.5px] font-medium text-[var(--color-text-secondary)]">
            {t('admin.credentials.email')}
          </label>
          <p className="m-0 font-mono text-[13px] text-[var(--color-text-primary)]">
            {email}
          </p>
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="temp-password"
            className="text-[12.5px] font-medium text-[var(--color-text-secondary)]"
          >
            {t('admin.credentials.tempPassword')}
          </label>
          <div className="flex items-center gap-2">
            <UiInput
              id="temp-password"
              readOnly
              value={password}
              className="h-10 flex-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 font-mono text-[13px] text-[var(--color-text-primary)]"
              onFocus={(e) => e.currentTarget.select()}
            />
            <UiButton
              onClick={handleCopy}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-transparent px-3 text-[13px] text-[var(--color-text-secondary)] cursor-pointer transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-primary)]"
            >
              <Copy size={14} />
              {copied
                ? t('admin.credentials.copied')
                : t('admin.credentials.copy')}
            </UiButton>
          </div>
        </div>
      </div>
    </MobileModal>
  );
}
