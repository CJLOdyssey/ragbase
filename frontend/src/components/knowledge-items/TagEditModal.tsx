import { useState } from 'react';
import { AppSelect } from '../common/app_select';
import { useTranslation } from 'react-i18next';
import MobileModal from '../shared/MobileModal';
import type { KnowledgeItem } from '../../types/knowledgeItems';
import UiButton from '@/ui/button';

interface TagEditModalProps {
  knowledge_item: KnowledgeItem;
  saving: boolean;
  onClose: () => void;
  onSave: (knowledgeItemId: string, tags: string[]) => void;
}

/** 精选标签编辑器 —— 标签在（重）建索引时随分块写入，
 * 并在召回工作台中兼作检索过滤器。 */
export default function TagEditModal({
  knowledge_item,
  saving,
  onClose,
  onSave,
}: TagEditModalProps) {
  const { t } = useTranslation();
  // 父组件按目标重新挂载该面板（key=knowledge_item.id）—— 初始状态是
  // 同步点；无需在 effect 中 setState。
  const [tags, setTags] = useState<string[]>(knowledge_item.tags ?? []);

  return (
    <MobileModal
      open={true}
      onClose={onClose}
      mode="sheet"
      title={`${t('knowledgeItems.tags.settingsTitle', {
        defaultValue: '标签设置',
      })} · ${knowledge_item.name}`}
      width={460}
      footer={
        <>
          <UiButton
            type="button"
            onClick={onClose}
            disabled={saving}
            className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md text-sm font-medium cursor-pointer border-none transition-colors duration-150 bg-[var(--color-surface-raised)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-primary)]"
          >
            {t('confirm.cancel')}
          </UiButton>
          <UiButton
            type="button"
            onClick={() => onSave(knowledge_item.id, tags)}
            disabled={saving || tags.length > 20}
            className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md text-sm font-medium cursor-pointer border-none transition-colors duration-150 bg-[var(--color-accent)] text-white hover:opacity-90 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {saving ? '...' : t('confirm.confirm')}
          </UiButton>
        </>
      }
    >
      <div className="flex flex-col gap-2 py-1">
        <AppSelect
          mode="tags"
          value={tags}
          onChange={(v: string[]) =>
            setTags(
              v.map((x) => x.trim().toLowerCase().slice(0, 32)).filter(Boolean),
            )
          }
          placeholder={t('knowledgeItems.tags.placeholder')}
          maxCount={20}
          className="w-full"
          aria-label={t('knowledgeItems.tags.title')}
        />
        <p className="text-xs text-[var(--color-text-muted)] m-0">
          {t('knowledgeItems.tags.hint')}
        </p>
      </div>
    </MobileModal>
  );
}
