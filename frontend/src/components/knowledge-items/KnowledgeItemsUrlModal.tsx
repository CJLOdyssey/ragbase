import { useTranslation } from 'react-i18next';
import MobileModal from '../shared/MobileModal';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';

interface KnowledgeItemsUrlModalProps {
  open: boolean;
  urlValue: string;
  urlName: string;
  onUrlChange: (v: string) => void;
  onNameChange: (v: string) => void;
  onClose: () => void;
  onSubmit: () => void;
  submitting: boolean;
}

export default function KnowledgeItemsUrlModal({
  open,
  urlValue,
  urlName,
  onUrlChange,
  onNameChange,
  onClose,
  onSubmit,
  submitting,
}: KnowledgeItemsUrlModalProps) {
  const { t } = useTranslation();
  if (!open) return null;

  return (
    <MobileModal
      open={true}
      onClose={onClose}
      mode="sheet"
      title={t('knowledgeItems.urlImport.title')}
      width={480}
      footer={
        <>
          <UiButton
            className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md text-sm font-medium cursor-pointer border-none transition-colors duration-150 bg-[var(--color-surface-raised)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)]"
            onClick={onClose}
          >
            {t('confirm.cancel')}
          </UiButton>
          <UiButton
            className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md text-sm font-medium cursor-pointer border-none transition-colors duration-150 bg-[var(--color-accent)] text-white hover:opacity-90 disabled:opacity-60 disabled:cursor-not-allowed"
            onClick={onSubmit}
            disabled={!urlValue.trim() || submitting}
          >
            {submitting
              ? t('knowledgeItems.urlImport.importing')
              : t('knowledgeItems.urlImport.submit')}
          </UiButton>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-[var(--color-text-primary)]">
            {t('knowledgeItems.urlImport.urlLabel')}
          </label>
          <UiInput
            type="url"
            className="w-full px-3 py-2 rounded-md text-sm bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-primary)] outline-none focus:border-[var(--color-accent)]"
            placeholder="https://example.com/document.pdf"
            value={urlValue}
            onChange={(e) => onUrlChange(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-[var(--color-text-primary)]">
            {t('knowledgeItems.urlImport.nameLabel')}
          </label>
          <UiInput
            type="text"
            className="w-full px-3 py-2 rounded-md text-sm bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-primary)] outline-none focus:border-[var(--color-accent)]"
            placeholder={t('knowledgeItems.urlImport.namePlaceholder')}
            value={urlName}
            onChange={(e) => onNameChange(e.target.value)}
          />
        </div>
      </div>
    </MobileModal>
  );
}
