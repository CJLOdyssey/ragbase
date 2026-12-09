import { useState } from 'react';
import EmptyState from '../shared/EmptyState';
import LoadingState from '../shared/LoadingState';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { listModels } from '@/data/models';
import KbConfigPanel from './detail/KbConfigPanel';
import KbDatasetTab from './detail/KbDatasetTab';
import KbDetailTopBar from './detail/KbDetailTopBar';
import { isKbDetailTab, type KbDetailTab } from './detail/kbDetailTypes';
import KbInfoPanel, { type KbModelField } from './detail/KbInfoPanel';
import KbSearchConfigModal from './detail/KbSearchConfigModal';
import KbSearchTestTab from './detail/KbSearchTestTab';
import { useKbDetail } from './detail/useKbDetail';
import { useKbSearchConfig } from './detail/useKbSearchConfig';
import KbInfoModal from './KbInfoModal';
import { useKbMutations } from './useKbMutations';
import '../../styles/knowledge-base.css';
import '../../styles/knowledge-base-detail.css';
import UiButton from '@/ui/button';

export default function KnowledgeBaseDetailPage() {
  const { t } = useTranslation();
  const { kbId } = useParams<{ kbId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { data: kb, isLoading, isError } = useKbDetail(kbId);
  const { config, setConfig } = useKbSearchConfig(kbId ?? '');
  const [searchConfigOpen, setSearchConfigOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);

  const requestedTab = searchParams.get('tab');
  const activeTab: KbDetailTab = isKbDetailTab(requestedTab)
    ? requestedTab
    : 'dataset';

  const { data: models = [], isLoading: modelsLoading } = useQuery({
    queryKey: ['models', 'knowledge-base'],
    queryFn: listModels,
  });

  const { updateMutation } = useKbMutations({
    closeForm: () => setEditOpen(false),
    closeDelete: () => undefined,
  });

  /**
   * 右侧信息栏的模型下拉：索引模型走 embedModel，文本/图片模型写入
   * parser_config。文本/图片模型变更会触发后端重索引，沿用编辑弹窗的
   * 同一套 updateMutation，避免两套保存逻辑漂移。
   */
  const handleModelChange = (field: KbModelField, value: string) => {
    if (!kb) return;
    if (field === 'embed') {
      if (!value || value === kb.embedModel) return;
      updateMutation.mutate({
        id: kb.id,
        name: kb.name,
        description: kb.description,
        embedModel: value,
      });
      return;
    }

    const parser = kb.parserConfig;
    const nextParser = {
      chunkSize: parser?.chunk_size ?? 512,
      overlap: parser?.overlap ?? 64,
      contextualRetrieval: parser?.contextual_retrieval ?? false,
      textModel:
        field === 'text' ? value || null : (parser?.text_model ?? undefined),
      imageModel:
        field === 'image' ? value || null : (parser?.image_model ?? undefined),
    };
    updateMutation.mutate({
      id: kb.id,
      name: kb.name,
      description: kb.description,
      parserConfig: nextParser,
    });
  };

  /** 头像只影响展示，后端按 parser_config 索引签名判断，不会触发重建。 */
  const handleAvatarChange = (avatar: string | null) => {
    if (!kb) return;
    const parser = kb.parserConfig;
    updateMutation.mutate({
      id: kb.id,
      name: kb.name,
      description: kb.description,
      parserConfig: {
        chunkSize: parser?.chunk_size ?? 512,
        overlap: parser?.overlap ?? 64,
        contextualRetrieval: parser?.contextual_retrieval ?? false,
        textModel: parser?.text_model ?? undefined,
        imageModel: parser?.image_model ?? undefined,
        avatar,
      },
    });
  };

  const goTab = (next: KbDetailTab) => {
    setSearchParams({ tab: next }, { replace: true });
  };

  const backToList = () => navigate('/knowledge-bases');

  if (isLoading) {
    return (
      <div className="kb-detail-page kb-detail-page--state">
        <LoadingState centered />
      </div>
    );
  }

  if (isError || !kb) {
    return (
      <div className="kb-detail-page kb-detail-page--state">
        <EmptyState
          icon={<span className="text-2xl">◈</span>}
          title={t('kb.detail.notFound', {
            defaultValue: '知识库不存在或无权访问',
          })}
          description={t('kb.detail.notFoundDesc', {
            defaultValue: '它可能已被删除，或不属于当前账号。',
          })}
          action={
            <UiButton
              type="button"
              className="kb-primary-button"
              onClick={backToList}
            >
              {t('kb.detail.back', { defaultValue: '返回知识库列表' })}
            </UiButton>
          }
        />
      </div>
    );
  }

  const openSearchConfig = () => setSearchConfigOpen(true);

  return (
    <div className="kb-workbench-page">
      <div className="kb-workbench-main">
        <KbDetailTopBar
          kb={kb}
          active={activeTab}
          onBack={backToList}
          onChange={goTab}
        />

        <div className="kb-workbench-main__body">
          {activeTab === 'dataset' && <KbDatasetTab kb={kb} />}
          {activeTab === 'search' && (
            <KbSearchTestTab
              kb={kb}
              config={config}
              onOpenConfig={openSearchConfig}
            />
          )}
          {activeTab === 'config' && (
            <KbConfigPanel
              kb={kb}
              onEdit={() => setEditOpen(true)}
              models={models}
              modelsLoading={modelsLoading}
              onChangeModel={handleModelChange}
              onChangeAvatar={handleAvatarChange}
              saving={updateMutation.isPending}
            />
          )}
        </div>
      </div>

      {activeTab !== 'config' && (
        <aside
          className="kb-workbench-side"
          aria-label={t('kb.detail.infoPanel', { defaultValue: '知识库信息' })}
        >
          <KbInfoPanel
            kb={kb}
            onEdit={() => setEditOpen(true)}
            models={models}
            modelsLoading={modelsLoading}
            onChangeModel={handleModelChange}
            onChangeAvatar={handleAvatarChange}
            saving={updateMutation.isPending}
          />
        </aside>
      )}

      <KbSearchConfigModal
        open={searchConfigOpen}
        kbName={kb.name}
        config={config}
        onClose={() => setSearchConfigOpen(false)}
        onApply={setConfig}
      />

      <KbInfoModal
        open={editOpen}
        kb={kb}
        saving={updateMutation.isPending}
        onClose={() => setEditOpen(false)}
        onSave={(name, description) => {
          updateMutation.mutate({
            id: kb.id,
            name,
            description,
          });
        }}
      />
    </div>
  );
}
