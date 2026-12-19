import { useCallback, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import UiButton from '@/ui/button';
import EmptyState from '../../shared/EmptyState';
import LoadingState from '../../shared/LoadingState';
import { useKbDetail } from '../../knowledge-base/detail/useKbDetail';
import ImportWizardHost from '../import-wizard/ImportWizardHost';
import UrlImportPanel from '../UrlImportPanel';
import '../../../styles/knowledge-base-detail.css';

/**
 * 文件导入独立页（/knowledge-bases/:kbId/import）。
 *
 * 对应参考稿的页面式四步导入：面包屑 + 返回 + 全宽内容区，
 * 不再是压在数据集列表上的弹窗——多文件、长分块预览都能横向铺开。
 * 参数设置作用于整个知识库（parser_config 是库级单一事实源）。
 */
export default function KnowledgeImportPage() {
  const { t } = useTranslation();
  const { kbId = '' } = useParams<{ kbId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: kb, isLoading, isError } = useKbDetail(kbId);
  const [source, setSource] = useState<'local' | 'url'>('local');

  const backToDataset = useCallback(() => {
    navigate(`/knowledge-bases/${kbId}?tab=dataset`);
  }, [kbId, navigate]);

  const backToList = useCallback(() => navigate('/knowledge-bases'), [navigate]);

  const handleFinished = useCallback(() => {
    // 导入完成后列表要立刻能看到新文件与索引状态。
    void queryClient.invalidateQueries({ queryKey: ['knowledgeItems'] });
    void queryClient.invalidateQueries({ queryKey: ['knowledge-bases'] });
    backToDataset();
  }, [backToDataset, queryClient]);

  if (isLoading) {
    return (
      <div className="kb-workbench-page kb-detail-page--state">
        <LoadingState centered />
      </div>
    );
  }

  if (isError || !kb) {
    return (
      <div className="kb-workbench-page kb-detail-page--state">
        <EmptyState
          icon={<span className="text-2xl">◈</span>}
          title={t('kb.detail.notFound', {
            defaultValue: '知识库不存在或无权访问',
          })}
          description={t('kb.detail.notFoundDesc', {
            defaultValue: '它可能已被删除，或不属于当前账号。',
          })}
          action={
            <UiButton type="button" className="kb-primary-button" onClick={backToList}>
              {t('kb.detail.back', { defaultValue: '返回知识库列表' })}
            </UiButton>
          }
        />
      </div>
    );
  }

  return (
    <div className="kb-workbench-page kb-import-page" data-testid="kb-import-page">
      <div className="kb-workbench-main">
        <div className="kb-workbench-main__body">
          <div
            className="flex items-center gap-1 border-b border-[var(--color-border-subtle)] px-4 pt-3"
            role="tablist"
            aria-label={t('knowledgeItems.importPage.sourceTabsLabel', {
              defaultValue: '导入来源',
            })}
            data-testid="import-source-tabs"
          >
            <UiButton
              type="button"
              role="tab"
              aria-selected={source === 'local'}
              variant={source === 'local' ? 'primary' : 'ghost'}
              size="sm"
              data-testid="import-source-local"
              onClick={() => setSource('local')}
            >
              {t('knowledgeItems.importPage.sourceLocal', {
                defaultValue: '本地文件',
              })}
            </UiButton>
            <UiButton
              type="button"
              role="tab"
              aria-selected={source === 'url'}
              variant={source === 'url' ? 'primary' : 'ghost'}
              size="sm"
              data-testid="import-source-url"
              onClick={() => setSource('url')}
            >
              {t('knowledgeItems.importPage.sourceUrl', {
                defaultValue: '从 URL 导入',
              })}
            </UiButton>
          </div>
          {source === 'local' ? (
            <ImportWizardHost
              kbId={kb.id}
              initialConfig={kb.parserConfig}
              onClose={backToDataset}
              onFinished={handleFinished}
            />
          ) : (
            <UrlImportPanel kbId={kb.id} onFinished={handleFinished} />
          )}
        </div>
      </div>
    </div>
  );
}
