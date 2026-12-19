import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, FileText } from '@/components/icons/modules';
import type { IndexParseOptions } from '../../api/client/knowledgeItems';
import { getKnowledgeItem, indexKnowledgeItem, previewKnowledgeItemParse, type ParsePreviewResult } from '@/data/knowledge_items';
import type { KnowledgeItem } from '../../types/knowledgeItems';
import { useKbDetail } from '../knowledge-base/detail/useKbDetail';
import ParseConfigPanel from './import-wizard/ParseConfigPanel';
import {
  formatParseEngine,
  toWizardConfig,
  toWizardParseOptions,
  type WizardParserConfig,
} from './import-wizard/import_wizard_types';
import { toReindexFormConfig } from './ReindexParamsModal';
import UiButton from '@/ui/button';
import LoadingState from '../shared/LoadingState';
import EmptyState from '../shared/EmptyState';
import { useToast } from '../../utils/useToast';

interface RetrainFormProps {
  item: KnowledgeItem;
  fallback: WizardParserConfig;
  submitting: boolean;
  onBack: () => void;
  onSubmit: (options: IndexParseOptions) => void;
}

/**
 * 调整训练参数表单（独立页面，非弹窗）——与 FastGPT 重训流程一致：
 * 从分块详情页跳转到参数页，按「参数设置 → 数据预览 → 确认」三步提交。
 */
function RetrainForm({ item, fallback, submitting, onBack, onSubmit }: RetrainFormProps) {
  const { t } = useTranslation();
  const [config, setConfig] = useState<WizardParserConfig>(() =>
    toReindexFormConfig(item, fallback),
  );
  const patch = (next: Partial<WizardParserConfig>) =>
    setConfig((prev) => ({ ...prev, ...next }));

  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [preview, setPreview] = useState<ParsePreviewResult | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');

  const loadPreview = async () => {
    setPreviewLoading(true);
    setPreviewError('');
    try {
      const result = await previewKnowledgeItemParse(item.id, {
        limit: 10,
        ...toWizardParseOptions(config),
      } as Parameters<typeof previewKnowledgeItemParse>[1]);
      setPreview(result);
    } catch {
      setPreview(null);
      setPreviewError(
        t('knowledgeItems.wizard.preview.failed', {
          defaultValue: '解析失败，请调整参数后重试',
        }),
      );
    } finally {
      setPreviewLoading(false);
    }
  };

  const goNext = () => {
    if (step === 0) {
      setStep(1);
      void loadPreview();
      return;
    }
    setStep(2);
  };

  const steps: [0 | 1 | 2, string][] = [
    [0, t('knowledgeItems.wizard.steps.config', { defaultValue: '参数设置' })],
    [1, t('knowledgeItems.wizard.steps.preview', { defaultValue: '数据预览' })],
    [2, t('knowledgeItems.wizard.steps.confirm', { defaultValue: '确认上传' })],
  ];
  const chunkUnit = t('knowledgeItems.wizard.preview.chunkCountShort', {
    defaultValue: '个分块',
  });

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--color-surface)] text-[var(--color-text-primary)]">
      <header className="shrink-0 border-b border-[var(--color-border-subtle)] px-6 py-4">
        <UiButton
          type="button"
          variant="unstyled"
          onClick={onBack}
          className="inline-flex h-8 items-center gap-3 rounded-full pr-2 text-[16px] text-[var(--color-text-primary)] transition-colors hover:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--color-border)]">
            <ArrowLeft size={16} />
          </span>
          {t('common.back', { defaultValue: '返回' })}
        </UiButton>
        <div className="mt-4 flex items-center gap-3">
          <FileText size={21} className="shrink-0 text-[var(--color-text-muted)]" />
          <h1 className="m-0 text-[21px] font-semibold leading-[1.3]">
            {t('knowledgeItems.detail.trainParams', { defaultValue: '调整训练参数' })}
          </h1>
          <span className="truncate text-sm text-[var(--color-text-muted)]" title={item.name}>
            {item.name}
          </span>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
        <div className="mx-auto flex w-full max-w-[720px] flex-col gap-5" data-testid="reindex-params">
          <ol
            className="m-0 flex list-none items-center gap-4 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface)] px-4 py-3 p-0"
            data-testid="reindex-steps"
          >
            {steps.map(([index, label]) => (
              <li key={index} className="flex flex-1 items-center gap-2 text-xs">
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-medium ${
                    step === index
                      ? 'bg-[var(--color-accent)] text-white'
                      : step > index
                        ? 'bg-[var(--color-accent-tint)] text-[var(--color-accent)]'
                        : 'bg-[var(--color-surface-hover)] text-[var(--color-text-muted)]'
                  }`}
                >
                  {index + 1}
                </span>
                <span
                  className={
                    step === index
                      ? 'text-[var(--color-text-primary)]'
                      : 'text-[var(--color-text-muted)]'
                  }
                >
                  {label}
                </span>
              </li>
            ))}
          </ol>

          {step === 0 && (
            <>
              <p className="m-0 text-xs leading-5 text-[var(--color-text-muted)]">
                {t('knowledgeItems.detail.reindexHint', {
                  defaultValue:
                    '参数默认取该文件上次导入时的设置；改动只作用于本次索引，不会修改知识库默认值。',
                })}
              </p>
              <ParseConfigPanel config={config} onChange={patch} testIdPrefix="reindex" />
            </>
          )}

          {step === 1 && (
            <div className="flex flex-col gap-3" data-testid="reindex-preview">
              {previewLoading && (
                <p className="m-0 text-sm text-[var(--color-text-muted)]">
                  {t('knowledgeItems.wizard.preview.loading', { defaultValue: '正在解析预览…' })}
                </p>
              )}
              {!previewLoading && previewError && (
                <div className="flex items-center gap-3 rounded-lg border border-[var(--color-border)] px-3 py-2.5 text-sm">
                  <span className="text-[var(--color-danger-strong)]">{previewError}</span>
                  <UiButton variant="secondary" onClick={() => void loadPreview()}>
                    {t('knowledgeItems.wizard.preview.retry', { defaultValue: '重试' })}
                  </UiButton>
                </div>
              )}
              {!previewLoading && preview && (
                <>
                  <p className="m-0 flex items-center gap-2 text-xs text-[var(--color-text-muted)]">
                    <span>
                      {t('knowledgeItems.wizard.preview.count', {
                        defaultValue: '共 {{count}} 个分块，最多展示 {{shown}} 个',
                        count: preview.total,
                        shown: preview.chunks.length,
                      })}
                    </span>
                    {preview.parseEngine && (
                      <span
                        className="rounded-full bg-[var(--color-surface-hover)] px-2 py-0.5 text-[11px]"
                        data-testid="reindex-preview-engine"
                      >
                        {formatParseEngine(preview.parseEngine)}
                      </span>
                    )}
                  </p>
                  <div className="flex flex-col gap-2.5">
                    {preview.chunks.map((chunk, i) => (
                      <div
                        key={i}
                        className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-3"
                      >
                        <div className="mb-1.5 flex items-center gap-2 text-xs text-[var(--color-text-muted)]">
                          <span>
                            {i + 1}/{preview.total} {chunkUnit}
                          </span>
                          {chunk.index !== undefined && <span>#{chunk.index}</span>}
                        </div>
                        <p className="m-0 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-[var(--color-text-primary)]">
                          {chunk.text}
                        </p>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="flex flex-col gap-4" data-testid="reindex-confirm">
              <div className="overflow-hidden rounded-lg border border-[var(--color-border)]">
                <div className="grid grid-cols-[1fr_120px_100px] border-b border-[var(--color-border-subtle)] bg-transparent px-4 py-2.5 text-xs text-[var(--color-text-muted)]">
                  <span>{t('knowledgeItems.wizard.confirm.source', { defaultValue: '来源名' })}</span>
                  <span>{t('knowledgeItems.wizard.confirm.status', { defaultValue: '状态' })}</span>
                  <span>{t('knowledgeItems.wizard.confirm.action', { defaultValue: '操作' })}</span>
                </div>
                <div className="grid grid-cols-[1fr_120px_100px] items-center px-4 py-3 text-sm">
                  <span className="truncate text-[var(--color-text-primary)]">{item.name}</span>
                  <span className="text-xs text-[var(--color-text-muted)]">
                    {t('knowledgeItems.wizard.confirm.waiting', { defaultValue: '等待中' })}
                  </span>
                  <span className="text-xs text-[var(--color-text-muted)]">—</span>
                </div>
              </div>
              <p className="m-0 text-xs leading-5 text-[var(--color-text-muted)]">
                {t('knowledgeItems.detail.reindexHint', {
                  defaultValue:
                    '参数默认取该文件上次导入时的设置；改动只作用于本次索引，不会修改知识库默认值。',
                })}
              </p>
            </div>
          )}

          <div className="sticky bottom-0 flex justify-end gap-2 border-t border-[var(--color-border-subtle)] bg-[var(--color-surface)] pt-4">
            <UiButton variant="secondary" disabled={submitting} onClick={onBack}>
              {t('common.cancel', { defaultValue: '取消' })}
            </UiButton>
            {step < 2 ? (
              <UiButton variant="primary" data-testid="reindex-next" onClick={goNext}>
                {t('knowledgeItems.wizard.footer.next', { defaultValue: '下一步' })}
              </UiButton>
            ) : (
              <UiButton
                variant="primary"
                disabled={submitting}
                data-testid="reindex-submit"
                onClick={() => onSubmit(toWizardParseOptions(config) as IndexParseOptions)}
              >
                {submitting
                  ? t('knowledgeItems.list.indexing', { defaultValue: '索引中…' })
                  : t('knowledgeItems.detail.startRetrain', { defaultValue: '开始重建索引' })}
              </UiButton>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

/**
 * 调整训练参数独立页面 —— 替代原来的 ReindexParamsModal 弹窗，
 * 对齐 FastGPT 从分块详情页跳转到重训流程页的交互。
 */
export default function KnowledgeItemRetrainPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const itemQuery = useQuery({
    queryKey: ['knowledge-item-detail', id],
    queryFn: () => getKnowledgeItem(id!),
    enabled: Boolean(id),
  });
  const item = itemQuery.data;
  const kbQuery = useKbDetail(item?.knowledgeBaseId ?? undefined);
  const kb = kbQuery.data;

  const indexMutation = useMutation({
    mutationFn: (options: IndexParseOptions) => indexKnowledgeItem(item!.id, options),
    onSuccess: () => {
      if (!item) return;
      void queryClient.invalidateQueries({ queryKey: ['knowledge-item-detail', item.id] });
      void queryClient.invalidateQueries({ queryKey: ['knowledge-item-progress', item.id] });
      void queryClient.invalidateQueries({ queryKey: ['knowledge_item-chunks', item.id] });
      toast(t('knowledgeItems.list.indexSuccess'), 'success');
      navigate(`/knowledge-items/${item.id}`);
    },
    onError: (err) => {
      const message = (err as { message?: string } | null)?.message;
      toast(message || t('toast.error', { defaultValue: '操作失败' }), 'error');
    },
  });

  if (!id) return <Navigate to="/knowledge-items" replace />;
  if (itemQuery.isLoading) return <LoadingState />;
  if (itemQuery.isError || !item) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 py-10">
        <EmptyState title={t('knowledgeItems.detail.notFound')} />
        <UiButton variant="secondary" onClick={() => navigate(-1)}>
          {t('common.back', { defaultValue: '返回' })}
        </UiButton>
      </div>
    );
  }

  const backToDetail = () => navigate(`/knowledge-items/${item.id}`);
  if (item.knowledgeBaseId && kbQuery.isLoading) return <LoadingState />;
  if (item.knowledgeItemType !== 'document' || !item.knowledgeBaseId) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 py-10">
        <EmptyState
          title={
            item.knowledgeItemType !== 'document'
              ? t('knowledgeItems.list.documentsOnly')
              : t('knowledgeItems.detail.assignKbFirst', { defaultValue: '请先归属知识库' })
          }
        />
        <UiButton variant="secondary" onClick={backToDetail}>
          {t('common.back', { defaultValue: '返回' })}
        </UiButton>
      </div>
    );
  }

  return (
    <RetrainForm
      key={item.id}
      item={item}
      fallback={toWizardConfig(kb?.parserConfig)}
      submitting={indexMutation.isPending}
      onBack={backToDetail}
      onSubmit={(options) => indexMutation.mutate(options)}
    />
  );
}
