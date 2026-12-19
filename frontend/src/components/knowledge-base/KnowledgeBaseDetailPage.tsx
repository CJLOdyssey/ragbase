import { useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import EmptyState from '../shared/EmptyState';
import LoadingState from '../shared/LoadingState';
import { listModels } from '@/data/models';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import KbDatasetTab from './detail/KbDatasetTab';
import KbDetailTopBar from './detail/KbDetailTopBar';
import { isKbDetailTab, type KbDetailTab } from './detail/kbDetailTypes';
import KbInfoPanel, { type KbModelField } from './detail/KbInfoPanel';
import KbSearchConfigModal from './detail/KbSearchConfigModal';
import KbSearchTestTab from './detail/KbSearchTestTab';
import { useKbDetail } from './detail/useKbDetail';
import { useKbSearchConfig } from './detail/useKbSearchConfig';
import KbInfoModal from './KbInfoModal';
import KnowledgeExportModal from './KnowledgeExportModal';
import { useKbMutations } from './useKbMutations';
import '../../styles/knowledge-base.css';
import '../../styles/knowledge-base-detail.css';
import type { KbParserConfig, ParserConfigForm } from '@/data/knowledge_bases';
import UiButton from '@/ui/button';

function resolveCanSearch(roles?: string[]): boolean {
  if (!roles) return false;
  return roles.includes('admin') || roles.includes('auditor');
}

function resolveActiveTab(
  requestedTab: string | null,
  canSearch: boolean,
): KbDetailTab {
  if (requestedTab === 'search' && !canSearch) return 'dataset';
  return isKbDetailTab(requestedTab) ? requestedTab : 'dataset';
}

/** 保留已有的分块/头像/文本模型配置，只覆盖本次改动的字段。 */
function buildParserConfig(
  parser: KbParserConfig | null | undefined,
  overrides: Partial<ParserConfigForm> = {},
): ParserConfigForm {
  return {
    chunkSize: parser?.chunk_size ?? 512,
    overlap: parser?.overlap ?? 64,
    contextualRetrieval: parser?.contextual_retrieval ?? false,
    avatar: parser?.avatar ?? null,
    textModel: parser?.text_model ?? null,
    ...overrides,
  };
}

function resolveEmbedModel(
  value: string,
  models: { id: string; type: string }[],
): string {
  if (value) return value;
  return models.find((model) => model.type === 'embedding')?.id || '';
}

export default function KnowledgeBaseDetailPage() {
  const { t } = useTranslation();
  const { kbId } = useParams<{ kbId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { data: kb, isLoading, isError } = useKbDetail(kbId);
  const { user } = useAuth();
  const canSearch = resolveCanSearch(user?.roles);
  const { config, setConfig } = useKbSearchConfig(kbId ?? '');
  const [searchConfigOpen, setSearchConfigOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  const requestedTab = searchParams.get('tab');
  const activeTab = resolveActiveTab(requestedTab, canSearch);

  const { data: models = [], isLoading: modelsLoading } = useQuery({
    queryKey: ['models', 'knowledge-base'],
    queryFn: listModels,
  });

  const { updateMutation } = useKbMutations({
    closeForm: () => setEditOpen(false),
    closeDelete: () => undefined,
  });

  /** 右侧信息栏的模型下拉：嵌入模型变更会触发重索引，语言模型只保存配置。 */
  const handleModelChange = (field: KbModelField, value: string) => {
    if (!kb) return;
    if (field === 'text') {
      updateMutation.mutate({
        id: kb.id,
        name: kb.name,
        description: kb.description,
        parserConfig: buildParserConfig(kb.parserConfig, {
          textModel: value || null,
        }),
      });
      return;
    }
    // “自动”选项没有具体模型 ID 时，落到当前可用的第一个嵌入模型；
    // 否则下拉看起来可选，实际不会发生任何变化。
    const next = resolveEmbedModel(value, models);
    if (!next || next === kb.embedModel) return;
    updateMutation.mutate({
      id: kb.id,
      name: kb.name,
      description: kb.description,
      embedModel: next,
    });
  };

  /** 头像只影响展示，后端按 parser_config 索引签名判断，不会触发重建。 */
  const handleAvatarChange = (avatar: string | null) => {
    if (!kb) return;
    updateMutation.mutate({
      id: kb.id,
      name: kb.name,
      description: kb.description,
      parserConfig: buildParserConfig(kb.parserConfig, { avatar }),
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
          canSearch={canSearch}
          onExport={() => setExportOpen(true)}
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
        </div>
      </div>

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

      <KbSearchConfigModal
        open={searchConfigOpen}
        kbName={kb.name}
        config={config}
        onClose={() => setSearchConfigOpen(false)}
        onApply={setConfig}
      />

      <KnowledgeExportModal
        open={exportOpen}
        kb={kb}
        onClose={() => setExportOpen(false)}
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
