import { useTranslation } from 'react-i18next';
import MobileModal from '../shared/MobileModal';
import { useIsMobile } from '../../hooks/useMediaQuery';
import type { KnowledgeItem } from '../../types/knowledgeItems';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';

interface KnowledgeItemsRenameModalProps {
  target: KnowledgeItem | null;
  value: string;
  onValueChange: (v: string) => void;
  onClose: () => void;
  onConfirm: () => void;
}

function baseName(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx > 0 ? name.slice(0, idx) : name;
}

export default function KnowledgeItemsRenameModal({
  target,
  value,
  onValueChange,
  onClose,
  onConfirm,
}: KnowledgeItemsRenameModalProps) {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  if (!target) return null;

  return (
    <MobileModal
      open={true}
      onClose={onClose}
      mode="sheet"
      align={isMobile ? 'center' : 'top'}
      title={t('knowledgeItems.list.rename')}
      width={560}
      footer={
        <>
          <UiButton
            className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md text-sm font-medium cursor-pointer border-none transition-colors duration-150 bg-[var(--color-surface-raised)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)]"
            onClick={onClose}
          >
            {t('common.close', { defaultValue: '关闭' })}
          </UiButton>
          <UiButton
            className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md text-sm font-medium cursor-pointer border-none transition-colors duration-150 bg-[var(--color-accent)] text-white hover:opacity-90"
            onClick={onConfirm}
          >
            {t('knowledgeItems.list.renameConfirm', { defaultValue: '确认' })}
          </UiButton>
        </>
      }
    >
      <UiInput
        type="text"
        className="w-full px-3 py-2 rounded-md text-sm bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-primary)] outline-none focus:border-[var(--color-accent)]"
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
        data-testid="rename-input"
        aria-label={t('knowledgeItems.list.rename')}
        placeholder={baseName(target.name)}
      />
    </MobileModal>
  );
}
