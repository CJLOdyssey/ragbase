import { useRef, useState } from 'react';
import MobileModal from '../shared/MobileModal';
import { useTranslation } from 'react-i18next';
import type { KnowledgeBase } from '@/data/knowledge_bases';
import '../../styles/kb-create-modal.css';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';
import UiTextarea from '@/ui/textarea';

interface KbInfoModalProps {
  open: boolean;
  kb: KnowledgeBase | null;
  saving?: boolean;
  onClose: () => void;
  onSave: (name: string, description: string) => void;
}

const DESCRIPTION_MAX = 500;

/**
 * 知识库「编辑信息」弹窗 —— 仅名称 + 介绍。
 * 列表卡片菜单和详情页信息栏铅笔共用这一套表单，避免出现两种编辑入口
 * 却分别修改模型/头像/名称的割裂行为。
 *
 * 表单初值直接由 props 初始化，**不再用 effect 回写**：
 * 关闭时整体卸载（`open ? <Dialog/> : null`），下次打开重新挂载，
 * 天然拿到最新的 kb 值，也就不会出现「effect 里同步 setState」的级联渲染。
 */
export default function KbInfoModal({ open, ...rest }: KbInfoModalProps) {
  return open ? <KbInfoDialog {...rest} /> : null;
}

function KbInfoDialog({
  kb,
  saving = false,
  onClose,
  onSave,
}: Omit<KbInfoModalProps, 'open'>) {
  const { t } = useTranslation();
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(kb?.name ?? '');
  const [description, setDescription] = useState(kb?.description ?? '');
  const [nameError, setNameError] = useState(false);

  const submit = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError(true);
      nameRef.current?.focus();
      return;
    }
    onSave(trimmed, description.trim());
  };

  return (
    <MobileModal
      open
      onClose={onClose}
      mode="sheet"
      title={t('kb.editInfoTitle', { defaultValue: '编辑信息' })}
      width={520}
      className="kb-create-modal kb-info-modal"
      footer={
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
            onClick={submit}
            disabled={saving}
          >
            {saving && (
              <span className="kb-create__spinner" aria-hidden="true" />
            )}
            {saving
              ? t('confirm.saving', { defaultValue: '保存中…' })
              : t('confirm.confirm', { defaultValue: '确定' })}
          </UiButton>
        </>
      }
    >
      <div className="kb-info-edit">
        <label className="kb-info-edit__field">
          <span className="kb-info-edit__label">
            <span className="kb-info-edit__req" aria-hidden="true">
              *
            </span>
            {t('kb.name', { defaultValue: '名称' })}
          </span>
          <UiInput
            ref={nameRef}
            data-testid="kb-info-name-input"
            className={`kb-info-edit__input${nameError ? ' is-error' : ''}`}
            value={name}
            maxLength={30}
            autoFocus
            aria-invalid={nameError}
            placeholder={t('kb.namePlaceholder', {
              defaultValue: '如：产品文档库',
            })}
            onChange={(event) => {
              setName(event.target.value);
              if (nameError) setNameError(false);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') submit();
            }}
          />
          {nameError && (
            <span className="kb-info-edit__error" role="alert">
              {t('kb.nameRequired', { defaultValue: '请输入名称' })}
            </span>
          )}
        </label>

        <label className="kb-info-edit__field">
          <span className="kb-info-edit__label">
            {t('kb.intro', { defaultValue: '介绍' })}
          </span>
          <UiTextarea
            data-testid="kb-info-description-input"
            className="kb-info-edit__textarea"
            value={description}
            maxLength={DESCRIPTION_MAX}
            rows={4}
            placeholder={t('kb.descriptionPlaceholder', {
              defaultValue: '简要介绍这个知识库的用途',
            })}
            onChange={(event) => setDescription(event.target.value)}
          />
          <span className="kb-info-edit__count" aria-hidden="true">
            {description.length}/{DESCRIPTION_MAX}
          </span>
        </label>
      </div>
    </MobileModal>
  );
}
