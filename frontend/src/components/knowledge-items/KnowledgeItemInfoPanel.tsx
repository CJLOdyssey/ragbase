import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Eye } from '@/components/icons/modules';
import { useTranslation } from 'react-i18next';
import type { KnowledgeBase } from '@/data/knowledge_bases';
import type { KnowledgeItem } from '../../types/knowledgeItems';
import type { KnowledgeItemChunk } from '../../api/client/knowledgeItems';
import { getKnowledgeItemContent } from '@/data/knowledge_items';
import UiButton from '@/ui/button';
import Field from '@/ui/field';
import LoadingState from '../shared/LoadingState';
import MobileModal from '../shared/MobileModal';

export interface KnowledgeItemInfoPanelProps {
  item: KnowledgeItem;
  /** 已加载的分块列表（用于「原文长度」统计；未加载时显示占位）。 */
  chunks?: KnowledgeItemChunk[];
  /** 所属知识库（parserConfig 提供 3 个展示开关与分块参数）。 */
  kb?: KnowledgeBase;
  className?: string;
}

function formatSize(bytes?: number | null): string {
  if (!bytes) return '0 KB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function formatDate(v?: string | null): string {
  if (!v) return '—';
  try {
    return new Date(v).toLocaleString();
  } catch {
    return v;
  }
}

/**
 * 资源详情页右侧元数据面板 —— 16 个字段 + 查看原始内容。
 *
 * 字段口径与参考稿一致（集合 ID / 数据来源 / 数据集名称 / …），
 * 三个解析开关读 kb.parserConfig（title_index / image_index /
 * auto_supp_index），旧库缺键时按 No 兜底。
 * 集合标签渲染真实标签胶囊（不复刻参考稿的 [object Object] 缺陷）。
 */
export default function KnowledgeItemInfoPanel({
  item,
  chunks,
  kb,
  className = '',
}: KnowledgeItemInfoPanelProps) {
  const { t } = useTranslation();
  const [contentOpen, setContentOpen] = useState(false);

  const contentQuery = useQuery({
    queryKey: ['knowledge-item-content', item.id],
    queryFn: () => getKnowledgeItemContent(item.id),
    enabled: contentOpen,
  });

  const config = kb?.parserConfig;
  const textLength = chunks
    ? chunks.reduce((sum, c) => sum + (c.text?.length ?? 0), 0)
    : null;
  const pdfEnhanced = item.format === 'pdf' && item.indexed;
  const tags = item.tags ?? [];

  const boolValue = (v?: boolean) =>
    v ? t('knowledgeItems.detail.yes') : t('knowledgeItems.detail.no');

  const labelCls = 'text-xs font-normal text-[var(--color-text-muted)]';

  return (
    <aside
      className={`flex flex-col gap-4 ${className}`.trim()}
      data-testid="ki-info-panel"
    >
      <h2 className="text-base font-semibold text-[var(--color-text-primary)] m-0">
        {t('knowledgeItems.detail.metaTitle')}
      </h2>

      <Field label={t('knowledgeItems.detail.collectionId')} labelClassName={labelCls}>
        <p className="text-sm text-[var(--color-text-primary)] break-all m-0 font-mono">
          {item.id}
        </p>
      </Field>

      <Field label={t('knowledgeItems.detail.dataSource')} labelClassName={labelCls}>
        <p className="text-sm text-[var(--color-text-primary)] m-0">
          {item.source === 'upload' || !item.source
            ? t('knowledgeItems.detail.sourceFile')
            : item.source}
        </p>
      </Field>

      <Field label={t('knowledgeItems.detail.datasetName')} labelClassName={labelCls}>
        <p className="text-sm text-[var(--color-text-primary)] break-words m-0">
          {item.name}
        </p>
      </Field>

      <Field label={t('knowledgeItems.detail.sourceSize')} labelClassName={labelCls}>
        <p className="text-sm text-[var(--color-text-primary)] m-0">
          {formatSize(item.sizeBytes)}
        </p>
      </Field>

      <Field label={t('knowledgeItems.detail.createdAt')} labelClassName={labelCls}>
        <p className="text-sm text-[var(--color-text-primary)] m-0">
          {formatDate(item.createdAt)}
        </p>
      </Field>

      <Field label={t('knowledgeItems.detail.updatedAt')} labelClassName={labelCls}>
        <p className="text-sm text-[var(--color-text-primary)] m-0">
          {formatDate(item.updatedAt)}
        </p>
      </Field>

      {item.indexError ? (
        <p role="alert" className="text-xs text-[var(--color-danger-strong)] m-0">
          {item.indexError}
        </p>
      ) : null}

      <Field label={t('knowledgeItems.detail.pdfEnhanced')} labelClassName={labelCls}>
        <p className="text-sm text-[var(--color-text-primary)] m-0">
          {boolValue(pdfEnhanced)}
        </p>
      </Field>

      <Field label={t('knowledgeItems.detail.textLength')} labelClassName={labelCls}>
        <p className="text-sm text-[var(--color-text-primary)] m-0 tabular-nums">
          {textLength ?? '—'}
        </p>
      </Field>

      <Field label={t('knowledgeItems.detail.processMode')} labelClassName={labelCls}>
        <p className="text-sm text-[var(--color-text-primary)] m-0">
          {t('knowledgeItems.detail.processModeValue')}
        </p>
      </Field>

      <Field label={t('knowledgeItems.detail.titleIndex')} labelClassName={labelCls}>
        <p className="text-sm text-[var(--color-text-primary)] m-0">
          {boolValue(config?.title_index)}
        </p>
      </Field>

      <Field label={t('knowledgeItems.detail.imageIndex')} labelClassName={labelCls}>
        <p className="text-sm text-[var(--color-text-primary)] m-0">
          {boolValue(config?.image_index)}
        </p>
      </Field>

      <Field label={t('knowledgeItems.detail.autoSuppIndex')} labelClassName={labelCls}>
        <p className="text-sm text-[var(--color-text-primary)] m-0">
          {boolValue(config?.auto_supp_index)}
        </p>
      </Field>

      <Field label={t('knowledgeItems.detail.chunkSizeLabel')} labelClassName={labelCls}>
        <p className="text-sm text-[var(--color-text-primary)] m-0 tabular-nums">
          {config?.chunk_size ?? '—'}
        </p>
      </Field>

      <Field label={t('knowledgeItems.detail.indexSize')} labelClassName={labelCls}>
        <p className="text-sm text-[var(--color-text-primary)] m-0 tabular-nums">
          {config?.overlap ?? '—'}
        </p>
      </Field>

      <Field label={t('knowledgeItems.detail.collectionTags')} labelClassName={labelCls}>
        {tags.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {tags.map((tag) => (
              <span
                key={tag}
                className="px-2 py-0.5 rounded-full text-2xs bg-[var(--color-surface-hover)] text-[var(--color-text-secondary)]"
              >
                {tag}
              </span>
            ))}
          </div>
        ) : (
          <p className="text-sm text-[var(--color-text-muted)] m-0">—</p>
        )}
      </Field>

      <UiButton
        type="button"
        variant="secondary"
        leadingIcon={<Eye size={14} />}
        onClick={() => setContentOpen(true)}
        data-testid="view-original-content"
      >
        {t('knowledgeItems.detail.viewOriginal')}
      </UiButton>

      <MobileModal
        open={contentOpen}
        onClose={() => setContentOpen(false)}
        mode="fullscreen"
        title={t('knowledgeItems.detail.originalTitle')}
        width={720}
        footer={
          <UiButton variant="secondary" onClick={() => setContentOpen(false)}>
            {t('common.close')}
          </UiButton>
        }
      >
        {contentQuery.isLoading ? (
          <LoadingState />
        ) : contentQuery.isError ? (
          <p role="alert" className="text-sm text-[var(--color-danger)] m-0">
            {t('common.error')}
          </p>
        ) : (
          <>
            {contentQuery.data?.truncated ? (
              <p className="text-2xs text-[var(--color-text-muted)] m-0 mb-2">
                {t('knowledgeItems.detail.contentTruncated')}
              </p>
            ) : null}
            <pre className="whitespace-pre-wrap break-words text-sm leading-[1.7] text-[var(--color-text-primary)] font-sans m-0">
              {contentQuery.data?.content}
            </pre>
          </>
        )}
      </MobileModal>
    </aside>
  );
}
