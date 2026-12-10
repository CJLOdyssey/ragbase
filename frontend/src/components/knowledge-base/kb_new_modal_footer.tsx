import UiButton from '@/ui/button';
import { useTranslation } from 'react-i18next';

export interface KbNewModalFooterProps {
  mode: 'create' | 'edit';
  saving: boolean;
  canSubmit: boolean;
  onClose: () => void;
  onSubmit: () => void;
}

/** 弹窗 footer 独立出来，减少主组件的条件分支。 */
export default function KbNewModalFooter({
  mode,
  saving,
  canSubmit,
  onClose,
  onSubmit,
}: KbNewModalFooterProps) {
  const { t } = useTranslation();
  return (
    <>
      <UiButton
        type="button"
        className="kb-create__btn kb-create__btn--ghost"
        onClick={onClose}
        disabled={saving}
      >
        {t('kb.createModal.close', { defaultValue: '关闭' })}
      </UiButton>
      <UiButton
        type="button"
        className="kb-create__btn kb-create__btn--primary"
        onClick={onSubmit}
        disabled={saving || !canSubmit}
        title={
          canSubmit
            ? undefined
            : t('kb.createModal.embedModelRequired', {
                defaultValue: '请先在「API 管理」中配置嵌入模型',
              })
        }
      >
        {saving && <span className="kb-create__spinner" aria-hidden="true" />}
        {saving
          ? t('confirm.saving', { defaultValue: '保存中…' })
          : mode === 'create'
            ? t('kb.createModal.create', { defaultValue: '创建' })
            : t('confirm.confirm', { defaultValue: '确定' })}
      </UiButton>
    </>
  );
}
