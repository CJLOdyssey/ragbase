import type { ReactNode } from 'react';
import { AlertTriangle, OctagonX } from '@/components/icons/modules';
import { useTranslation } from 'react-i18next';
import MobileModal, { ModalFooter } from './MobileModal';

interface ConfirmDialogProps {
  title: string | ReactNode;
  message: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  icon?: ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
  width?: number;
}

export default function ConfirmDialog({
  title,
  message,
  confirmLabel: confirmLabelProp,
  cancelLabel: cancelLabelProp,
  danger,
  icon,
  onConfirm,
  onCancel,
  width,
}: ConfirmDialogProps) {
  const { t } = useTranslation();
  const confirmLabel = confirmLabelProp ?? t('confirm.confirm');
  const cancelLabel = cancelLabelProp ?? t('confirm.cancel');
  const Icon =
    icon ??
    (danger ? (
      <OctagonX
        size={24}
        className="text-[var(--color-danger)]"
        aria-label={t('confirm.danger')}
      />
    ) : (
      <AlertTriangle
        size={24}
        className="text-[var(--color-accent-soft)]"
        aria-label={t('confirm.info')}
      />
    ));

  return (
    <MobileModal
      open
      onClose={onCancel}
      size="sm"
      width={width}
      title={title}
      footer={
        <ModalFooter
          cancelLabel={cancelLabel}
          confirmLabel={confirmLabel}
          onCancel={onCancel}
          onConfirm={onConfirm}
          danger={danger}
        />
      }
    >
      <div className="flex items-start gap-4">
        {Icon}
        <div>
          <p className="mb-1 font-semibold">
            {danger ? t('confirm.danger') : t('confirm.info')}
          </p>
          <p>{message}</p>
        </div>
      </div>
    </MobileModal>
  );
}
