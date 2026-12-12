import { useToast } from '../../../utils/useToast';
import { Box, FileText, Pencil } from '@/components/icons/modules';
import type { KnowledgeBase } from '@/data/knowledge_bases';
import type { ModelInfo } from '@/data/models';
import UiButton from '@/ui/button';
import { useTranslation } from 'react-i18next';
import AvatarPicker from './avatar_picker';
import ModelSelect, { modelGlyph, modelOptions } from './model_select';

export type KbModelField = 'embed' | 'text';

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
}

function InfoHead({
  kb,
  onEdit,
  onChangeAvatar,
  saving,
}: Pick<KbInfoPanelProps, 'kb' | 'onEdit' | 'onChangeAvatar' | 'saving'>) {
  const { t } = useTranslation();
  return (
    <header className="kb-info__head">
      <AvatarPicker
        avatar={kb.parserConfig?.avatar}
        onSave={onChangeAvatar}
        disabled={saving}
        size={20}
        radius={4}
        fallback={<FileText size={12} />}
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
  );
}

function KbIdField({ kb }: { kb: KnowledgeBase }) {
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

  return (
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
  );
}

interface ModelFieldProps {
  kb: KnowledgeBase;
  models?: ModelInfo[];
  modelsLoading?: boolean;
  onChangeModel?: (field: KbModelField, value: string) => void;
  saving?: boolean;
}

function IndexModelField({
  kb,
  models,
  modelsLoading,
  onChangeModel,
  saving,
}: ModelFieldProps) {
  const { t } = useTranslation();
  const current = kb.embedModel || '';
  return (
    <ModelSelect
      label={t('kb.detail.indexModel', { defaultValue: '嵌入模型' })}
      value={current}
      icon={modelGlyph(models, current, <Box size={16} strokeWidth={2} />)}
      tone="var(--color-accent)"
      required
      options={[
        // 空值策略，不是模型：交给后端默认嵌入模型。
        {
          value: '',
          label: modelsLoading
            ? t('confirm.loading', { defaultValue: '加载中…' })
            : t('kb.autoModel', { defaultValue: '自动' }),
        },
        ...modelOptions(
          models,
          'embedding',
          current,
          current || t('kb.autoModel', { defaultValue: '自动' }),
        ),
      ]}
      onChange={(value) => onChangeModel?.('embed', value)}
      disabled={saving || !onChangeModel}
    />
  );
}

function TextModelField({
  kb,
  models,
  onChangeModel,
  saving,
}: ModelFieldProps) {
  const { t } = useTranslation();
  const current = kb.parserConfig?.text_model || '';
  return (
    <ModelSelect
      label={t('kb.detail.textModel', { defaultValue: '语言模型' })}
      value={current}
      icon={modelGlyph(models, current, <Box size={16} strokeWidth={2} />)}
      tone="var(--color-accent)"
      required
      options={[
        // 空值策略，不是模型：未选具体 LLM 时运行时跟随对话模型。
        {
          value: '',
          label: t('kb.detail.followChatModel', {
            defaultValue: '跟随对话模型',
          }),
        },
        ...modelOptions(models, 'llm', current, current),
      ]}
      onChange={(value) => onChangeModel?.('text', value)}
      disabled={saving || !onChangeModel}
    />
  );
}

/**
 * 知识库信息面板 —— 严格对应参考 HTML 的 sideBodyHtml。
 * 作为详情页右侧 d-side 展示，配置 Tab 已移除。
 */
export default function KbInfoPanel({
  kb,
  onEdit,
  models,
  modelsLoading,
  onChangeModel,
  onChangeAvatar,
  saving,
}: KbInfoPanelProps) {
  const { t } = useTranslation();
  const intro = kb.description?.trim();

  return (
    <div className="kb-info">
      <InfoHead
        kb={kb}
        onEdit={onEdit}
        onChangeAvatar={onChangeAvatar}
        saving={saving}
      />

      <div className={`kb-info__intro${intro ? '' : ' is-empty'}`}>
        {intro ||
          t('kb.detail.noIntro', { defaultValue: '这个知识库还没有介绍~' })}
      </div>

      <div className="kb-info__divider" />

      <KbIdField kb={kb} />

      <IndexModelField
        kb={kb}
        models={models}
        modelsLoading={modelsLoading}
        onChangeModel={onChangeModel}
        saving={saving}
      />

      <TextModelField
        kb={kb}
        models={models}
        onChangeModel={onChangeModel}
        saving={saving}
      />
    </div>
  );
}
