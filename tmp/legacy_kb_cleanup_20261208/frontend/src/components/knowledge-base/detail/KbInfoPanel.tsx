import type { KnowledgeBase } from '@/data/knowledge_bases';
import type { ModelInfo } from '@/data/models';
import { useToast } from '../../../utils/useToast';
import { FileText, ImageOff, MessageSquare, Pencil } from '@/components/icons/modules';
import { useTranslation } from 'react-i18next';
import UiButton from '@/ui/button';
import AvatarPicker from './avatar_picker';
import ModelSelect, { modelGlyph, modelOptions } from './model_select';

export type KbModelField = 'embed' | 'text' | 'image';

interface KbInfoPanelProps {
  kb: KnowledgeBase;
  onEdit: () => void;
  /** 当前用户可用的模型列表；加载失败时只展示知识库已绑定的模型。 */
  models?: ModelInfo[];
  modelsLoading?: boolean;
  /** 保存某个模型字段；不传时下拉仍可展开，但选择不会落库。 */
  onChangeModel?: (field: KbModelField, value: string) => void;
  /** 保存头像（emoji / data URL / null=恢复默认）。 */
  onChangeAvatar?: (avatar: string | null) => void;
  saving?: boolean;
  /** side：宽屏右侧 272px 信息栏；page：窄屏“配置”Tab 的完整页面。 */
  variant?: 'side' | 'page';
}

/** 参考稿 ICON.model：单颗四角星，三个模型字段共用，仅底色不同。 */
function ModelStar() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3l2.2 5.4L20 10.5l-5.8 2.1L12 18l-2.2-5.4L4 10.5l5.8-2.1z" />
    </svg>
  );
}

/**
 * 知识库信息面板 —— 严格对应参考 HTML 的 sideBodyHtml。
 * 宽屏作为右侧 d-side 展示；窄屏作为“配置”Tab 的页面内容复用。
 */
export default function KbInfoPanel({
  kb,
  onEdit,
  models,
  modelsLoading,
  onChangeModel,
  onChangeAvatar,
  saving,
  variant = 'side',
}: KbInfoPanelProps) {
  const { t } = useTranslation();
  const { toast } = useToast();

  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(kb.id);
      toast(
        t('kb.detail.idCopied', { defaultValue: '知识库 ID 已复制' }),
        'success',
      );
    } catch {
      toast(t('toast.error'), 'error');
    }
  };

  const intro = kb.description?.trim();

  return (
    <div className={`kb-info kb-info--${variant}`}>
      <header className="kb-info__head">
        <AvatarPicker
          avatar={kb.parserConfig?.avatar}
          onSave={onChangeAvatar}
          disabled={saving}
          size={variant === 'page' ? 28 : 20}
          radius={variant === 'page' ? 6 : 4}
          fallback={<FileText size={variant === 'page' ? 15 : 12} />}
        />
        <span className="kb-info__name" title={kb.name}>
          {kb.name}
        </span>
        <UiButton
          type="button"
          className="kb-info__edit"
          onClick={onEdit}
          aria-label={t('kb.edit', { defaultValue: '编辑' })}
          title={t('kb.edit', { defaultValue: '编辑' })}
        >
          <Pencil size={14} />
        </UiButton>
      </header>

      <div className={`kb-info__intro${intro ? '' : ' is-empty'}`}>
        {intro ||
          t('kb.detail.noIntro', { defaultValue: '这个知识库还没有介绍~' })}
      </div>

      <div className="kb-info__divider" />

      <div className="kb-info__field">
        <span className="kb-info__label">
          {t('kb.detail.kbId', { defaultValue: '知识库 ID' })}
        </span>
        <UiButton
          type="button"
          className="kb-info__id"
          onClick={copyId}
          title={t('kb.detail.copyId', { defaultValue: '复制知识库 ID' })}
        >
          <code>{kb.id}</code>
        </UiButton>
      </div>

      <ModelSelect
        label={t('kb.detail.indexModel', { defaultValue: '索引模型' })}
        value={kb.embedModel || ''}
        icon={modelGlyph(models, kb.embedModel || '', <ModelStar />)}
        tone="#7C3AED"
        required
        options={[
          {
            value: '',
            label: modelsLoading
              ? t('confirm.loading', { defaultValue: '加载中…' })
              : t('kb.autoModel', { defaultValue: '自动' }),
          },
          ...modelOptions(
            models,
            'embedding',
            kb.embedModel || '',
            kb.embedModel || t('kb.autoModel', { defaultValue: '自动' }),
          ),
        ]}
        onChange={(value) => onChangeModel?.('embed', value)}
        disabled={saving || !onChangeModel}
      />

      <ModelSelect
        label={t('kb.detail.textModel', { defaultValue: '文本理解模型' })}
        value={kb.parserConfig?.text_model || ''}
        icon={modelGlyph(
          models,
          kb.parserConfig?.text_model || '',
          <MessageSquare size={13} />,
        )}
        tone="var(--color-accent)"
        required
        options={[
          {
            value: '',
            label: t('kb.detail.followChatModel', {
              defaultValue: '跟随对话模型',
            }),
          },
          ...modelOptions(
            models,
            'llm',
            kb.parserConfig?.text_model || '',
            kb.parserConfig?.text_model || '',
          ),
        ]}
        onChange={(value) => onChangeModel?.('text', value)}
        disabled={saving || !onChangeModel}
      />

      <ModelSelect
        label={t('kb.detail.imageModel', { defaultValue: '图片理解模型' })}
        value={kb.parserConfig?.image_model || ''}
        icon={modelGlyph(
          models,
          kb.parserConfig?.image_model || '',
          <ImageOff size={13} />,
        )}
        tone="#0EA5A4"
        options={[
          {
            value: '',
            label: t('kb.detail.notConfigured', { defaultValue: '未设置' }),
          },
          ...modelOptions(
            models,
            'llm',
            kb.parserConfig?.image_model || '',
            kb.parserConfig?.image_model || '',
          ),
        ]}
        onChange={(value) => onChangeModel?.('image', value)}
        disabled={saving || !onChangeModel}
      />
    </div>
  );
}
