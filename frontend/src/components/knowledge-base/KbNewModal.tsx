import { useEffect, useMemo, useRef, useState } from 'react';
import MobileModal from '../shared/MobileModal';
import KbAvatar from './KbAvatar';
import '../../styles/kb-create-modal.css';
import { Box, HelpCircle, Server, Upload } from '@/components/icons/modules';
import type { KnowledgeBase, ParserConfigForm } from '@/data/knowledge_bases';
import type { ModelInfo } from '@/data/models';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';
import { useTranslation } from 'react-i18next';
import { modelGlyph } from './detail/model_select';
import {
  AVATAR_PRESETS,
  getInitialFields,
  readAvatarFile,
} from './kb_new_modal_fields';
import ModelSelect, { modelOptions } from './kb_new_modal_model_select';

/** 模型查询状态 — 集中管理加载/错误状态 */
interface ModelsState {
  models: ModelInfo[];
  loading: boolean;
  error: boolean;
}

export interface KbNewModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  /** 编辑目标；创建模式下省略。 */
  kb?: KnowledgeBase | null;
  modelsState: ModelsState;
  saving: boolean;
  onClose: () => void;
  onSave: (
    name: string,
    description: string,
    embedModel: string,
    parserConfig: ParserConfigForm,
  ) => void;
}

/** 弹窗 footer 独立出来，减少主组件的条件分支。 */
function KbNewModalFooter({
  mode,
  saving,
  canSubmit,
  onClose,
  onSubmit,
}: {
  mode: 'create' | 'edit';
  saving: boolean;
  canSubmit: boolean;
  onClose: () => void;
  onSubmit: () => void;
}) {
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

export default function KbNewModal({
  open,
  mode,
  kb = null,
  modelsState,
  saving,
  onClose,
  onSave,
}: KbNewModalProps) {
  const { t } = useTranslation();
  const initial = useMemo(() => getInitialFields(kb), [kb]);

  const [name, setName] = useState('');
  const [embedModel, setEmbedModel] = useState('');
  const [textModel, setTextModel] = useState('');
  const [imageModel, setImageModel] = useState('');
  const [avatar, setAvatar] = useState<string | undefined>(undefined);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [avatarError, setAvatarError] = useState('');
  const [nameError, setNameError] = useState(false);
  const [embedError, setEmbedError] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const avatarWrapRef = useRef<HTMLDivElement>(null);
  const avatarPopRef = useRef<HTMLDivElement>(null);

  const embeddingModels = useMemo(
    () => modelsState.models.filter((model) => model.type === 'embedding'),
    [modelsState.models],
  );
  const chatModels = useMemo(
    () => modelsState.models.filter((model) => model.type === 'llm'),
    [modelsState.models],
  );
  const firstEmbeddingId = embeddingModels[0]?.id ?? '';

  useEffect(() => {
    if (!open) return;
    setName(initial.name);
    setEmbedModel(initial.embedModel);
    setTextModel(initial.textModel);
    setImageModel(initial.imageModel);
    setAvatar(initial.avatar);
    setAvatarOpen(false);
    setAvatarError('');
    setNameError(false);
    setEmbedError(false);
  }, [open, initial]);

  // 模型列表通常晚于弹窗打开返回：只填补空值，绝不覆盖用户已选值。
  useEffect(() => {
    if (!open) return;
    if (firstEmbeddingId) {
      setEmbedModel((current) => current || firstEmbeddingId);
    }
  }, [open, firstEmbeddingId]);

  useEffect(() => {
    if (!avatarOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        avatarWrapRef.current?.contains(target) ||
        avatarPopRef.current?.contains(target)
      ) {
        return;
      }
      setAvatarOpen(false);
      setAvatarError('');
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () =>
      document.removeEventListener('pointerdown', onPointerDown, true);
  }, [avatarOpen]);

  const handleAvatarFile = async (file: File | undefined) => {
    if (!file) return;
    setAvatarError('');
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setAvatarError(
        t('kb.createModal.avatarInvalid', {
          defaultValue: '请选择 PNG、JPG 或 WebP 图片',
        }),
      );
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setAvatarError(
        t('kb.createModal.avatarTooLarge', {
          defaultValue: '图片不能超过 2MB',
        }),
      );
      return;
    }
    try {
      const dataUrl = await readAvatarFile(file);
      setAvatar(dataUrl);
      setAvatarOpen(false);
    } catch {
      setAvatarError(
        t('kb.createModal.avatarInvalid', {
          defaultValue: '请选择 PNG、JPG 或 WebP 图片',
        }),
      );
    }
  };

  const submit = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError(true);
      nameRef.current?.focus();
      return;
    }
    if (!embedModel) {
      setEmbedError(true);
      return;
    }
    onSave(trimmed, kb?.description ?? '', embedModel, {
      chunkSize: initial.config.chunkSize,
      overlap: initial.config.overlap,
      contextualRetrieval: initial.config.contextualRetrieval ?? false,
      ...(textModel ? { textModel } : {}),
      ...(imageModel ? { imageModel } : {}),
      ...(avatar !== undefined ? { avatar: avatar || null } : {}),
    });
  };

  const title =
    mode === 'create'
      ? t('kb.createGeneralTitle', { defaultValue: '创建知识库' })
      : t('kb.editTitle', { defaultValue: '编辑知识库' });

  return (
    <MobileModal
      open={open}
      onClose={onClose}
      mode="sheet"
      title={title}
      width={580}
      className="kb-create-modal"
      footer={
        <KbNewModalFooter
          mode={mode}
          saving={saving}
          canSubmit={
            mode === 'edit' ||
            (embeddingModels.length > 0 && Boolean(embedModel))
          }
          onClose={onClose}
          onSubmit={submit}
        />
      }
    >
      <div className="kb-create">
        <div className="kb-create__name-field">
          <span className="kb-create__label">
            {t('kb.createModal.avatarName', { defaultValue: '头像 & 名称' })}
          </span>
          <div className="kb-create__name-row">
            <div className="kb-create__avatar-wrap" ref={avatarWrapRef}>
              <UiButton
                type="button"
                className={`kb-create__avatar-trigger${
                  avatarOpen ? ' is-open' : ''
                }`}
                aria-label={t('kb.createModal.avatarTip', {
                  defaultValue: '点击设置头像',
                })}
                aria-haspopup="dialog"
                aria-expanded={avatarOpen}
                onClick={() => {
                  setAvatarOpen((current) => !current);
                  setAvatarError('');
                }}
              >
                <KbAvatar
                  avatar={avatar}
                  size={32}
                  radius={8}
                  fallback={<Server size={16} strokeWidth={2.2} />}
                />
                <span className="kb-create__avatar-tip" role="tooltip">
                  {t('kb.createModal.avatarTip', {
                    defaultValue: '点击设置头像',
                  })}
                </span>
              </UiButton>
            </div>
            <UiInput
              ref={nameRef}
              data-testid="kb-name-input"
              value={name}
              maxLength={30}
              autoFocus
              placeholder={t('kb.createModal.namePlaceholder', {
                defaultValue: '给知识库取一个名字',
              })}
              aria-label={t('kb.name', { defaultValue: '名称' })}
              aria-invalid={nameError}
              onChange={(event) => {
                setName(event.target.value);
                if (nameError) setNameError(false);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') submit();
              }}
              className={`kb-create__name-input${nameError ? ' is-error' : ''}`}
            />
          </div>

          {avatarOpen && (
            <div
              ref={avatarPopRef}
              className="kb-create__avatar-pop"
              role="dialog"
              aria-label={t('kb.createModal.avatarTitle', {
                defaultValue: '设置头像',
              })}
            >
              <div className="kb-create__avatar-title">
                {t('kb.createModal.avatarTitle', {
                  defaultValue: '设置头像',
                })}
              </div>
              <div className="kb-create__avatar-grid">
                {AVATAR_PRESETS.map((preset) => (
                  <UiButton
                    key={preset}
                    type="button"
                    className={`kb-create__avatar-option${
                      avatar === preset ? ' is-active' : ''
                    }`}
                    aria-label={`${t('kb.createModal.avatarChoose', {
                      defaultValue: '选择头像',
                    })} ${preset}`}
                    aria-pressed={avatar === preset}
                    onClick={() => {
                      setAvatar(preset);
                      setAvatarOpen(false);
                    }}
                  >
                    {preset}
                  </UiButton>
                ))}
              </div>
              <div className="kb-create__avatar-actions">
                <label className="kb-create__avatar-upload">
                  <Upload size={13} aria-hidden="true" />
                  {t('kb.createModal.avatarUpload', {
                    defaultValue: '上传图片',
                  })}
                  <UiInput
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="kb-create__avatar-file"
                    onChange={(event) => {
                      void handleAvatarFile(event.target.files?.[0]);
                      event.target.value = '';
                    }}
                  />
                </label>
                {avatar !== undefined && (
                  <UiButton
                    type="button"
                    className="kb-create__avatar-reset"
                    onClick={() => {
                      setAvatar(undefined);
                      setAvatarOpen(false);
                      setAvatarError('');
                    }}
                  >
                    {t('kb.createModal.avatarReset', {
                      defaultValue: '恢复默认',
                    })}
                  </UiButton>
                )}
              </div>
              {avatarError && (
                <p className="kb-create__avatar-error" role="alert">
                  {avatarError}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="kb-create__row">
          <span className="kb-create__row-label">
            <span className="kb-create__req" aria-hidden="true">
              *
            </span>
            {t('kb.createModal.indexModel', { defaultValue: '嵌入模型' })}
            <span
              className="kb-create__help"
              title={t('kb.createModal.indexModelHelp', {
                defaultValue: '用于生成知识库向量，决定检索的语义空间',
              })}
            >
              <HelpCircle size={12} />
            </span>
          </span>
          <ModelSelect
            label={t('kb.createModal.indexModel', { defaultValue: '嵌入模型' })}
            value={embedModel}
            onChange={(value) => {
              setEmbedModel(value);
              if (embedError) setEmbedError(false);
            }}
            options={modelOptions(embeddingModels, embedModel)}
            placeholder={
              modelsState.loading
                ? t('confirm.loading', { defaultValue: '加载中…' })
                : modelsState.error
                  ? t('kb.embedModelsLoadFailed', {
                      defaultValue: '嵌入模型加载失败，请重试',
                    })
                  : t('kb.noEmbedModels', {
                      defaultValue: '先在「API 管理」中配置嵌入模型',
                    })
            }
            icon={modelGlyph(
              modelsState.models,
              embedModel,
              <Box size={16} strokeWidth={2} />,
            )}
            invalid={embedError}
          />
          {!modelsState.loading &&
            !modelsState.error &&
            embeddingModels.length === 0 && (
              <p className="kb-create__embed-hint">
                {t('kb.createModal.embedModelRequired', {
                  defaultValue: '请先在「API 管理」中配置嵌入模型',
                })}
              </p>
            )}
        </div>

        <div className="kb-create__row">
          <span className="kb-create__row-label">
            <span className="kb-create__req" aria-hidden="true">
              *
            </span>
            {t('kb.createModal.textModel', { defaultValue: '语言模型' })}
            <span
              className="kb-create__help"
              title={t('kb.createModal.textModelHelp', {
                defaultValue: '用于文档理解、问答拆分与上下文生成',
              })}
            >
              <HelpCircle size={12} />
            </span>
          </span>
          <ModelSelect
            label={t('kb.createModal.textModel', {
              defaultValue: '语言模型',
            })}
            value={textModel}
            onChange={setTextModel}
            options={[
              // 空值策略，不是模型：未选具体 LLM 时运行时跟随对话模型。
              {
                value: '',
                label: t('kb.createModal.followChatModel', {
                  defaultValue: '跟随对话模型',
                }),
              },
              ...modelOptions(chatModels, textModel),
            ]}
            placeholder={
              modelsState.loading
                ? t('confirm.loading', { defaultValue: '加载中…' })
                : t('kb.createModal.noTextModel', {
                    defaultValue: '暂无可用的文本模型',
                  })
            }
            icon={modelGlyph(
              modelsState.models,
              textModel,
              <Box size={16} strokeWidth={2} />,
            )}
          />
        </div>

        <div className="kb-create__row kb-create__row--optional">
          <span className="kb-create__row-label">
            {t('kb.createModal.imageModel', { defaultValue: '图片理解模型' })}
            <span
              className="kb-create__help"
              title={t('kb.createModal.imageModelHelp', {
                defaultValue: '用于图片内容识别；未配置时图片仅按文件名索引',
              })}
            >
              <HelpCircle size={12} />
            </span>
          </span>
          <ModelSelect
            label={t('kb.createModal.imageModel', {
              defaultValue: '图片理解模型',
            })}
            value={imageModel}
            onChange={setImageModel}
            options={[
              // 空值策略，不是模型：保持图片“仅存储”。
              {
                value: '',
                label: t('kb.createModal.unset', { defaultValue: '未配置' }),
              },
              ...modelOptions(chatModels, imageModel),
            ]}
            placeholder={t('kb.createModal.unset', { defaultValue: '未配置' })}
            icon={modelGlyph(
              modelsState.models,
              imageModel,
              <Box size={16} strokeWidth={2} />,
            )}
          />
        </div>
      </div>
    </MobileModal>
  );
}
