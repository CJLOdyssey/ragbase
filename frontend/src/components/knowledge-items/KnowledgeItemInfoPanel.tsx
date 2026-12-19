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
import MarkdownText from '../shared/MarkdownText';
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

/** 浏览器可直接渲染的类型：点开即在新标签页查看原文。 */
const RENDERABLE_EXT = /^(pdf|png|jpg|jpeg|gif|webp|bmp)$/;

function formatDate(v?: string | null): string {
  if (!v) return '—';
  try {
    return new Date(v).toLocaleString();
  } catch {
    return v;
  }
}

/**
 * 资源详情页右侧元数据面板 —— 字段口径与 FastGPT MetaDataCard 对齐。
 *
 * 有效解析配置 = 知识库默认 parserConfig 叠加条目自身 parseConfig 快照：
 * 文件在导入/重训时提交过参数后，详情页必须展示这份真实生效的快照，
 * 否则知识库默认值后续变更会造成展示与实际索引参数不一致。
 */
export default function KnowledgeItemInfoPanel({
  item,
  chunks,
  kb,
  className = '',
}: KnowledgeItemInfoPanelProps) {
  const { t } = useTranslation();
  const [contentOpen, setContentOpen] = useState(false);

  const ext = item.name.split('.').pop()?.toLowerCase() ?? '';
  const canRenderOriginal = RENDERABLE_EXT.test(ext);
  const contentQuery = useQuery({
    queryKey: ['knowledge-item-content', item.id],
    queryFn: () => getKnowledgeItemContent(item.id),
    enabled: contentOpen,
  });

  const openOriginal = () => {
    if (canRenderOriginal) {
      window.open(
        `/api/knowledge-items/${item.id}/file?inline=1`,
        '_blank',
        'noopener,noreferrer',
      );
      return;
    }
    setContentOpen(true);
  };

  const config = {
    ...(kb?.parserConfig ?? {}),
    ...(item.parseConfig ?? {}),
  };
  // 原文长度优先取后端解析时持久化的真实值（分块有重叠，直接求和会偏大）；
  // 旧条目没有该字段时回退到已加载分块的长度合计。
  const textLength =
    typeof item.rawTextLength === 'number'
      ? item.rawTextLength
      : chunks
        ? chunks.reduce((sum, c) => sum + (c.text?.length ?? 0), 0)
        : null;
  const pdfEnhanced = Boolean(config?.pdf_enhanced_parsing);
  const processModeLabel =
    config?.processing_mode === 'qa'
      ? t('knowledgeItems.detail.processModeQa', { defaultValue: 'QA 存储' })
      : t('knowledgeItems.detail.processModeValue');
  const tags = item.tags ?? [];

  const boolValue = (v?: boolean) =>
    v ? t('knowledgeItems.detail.yes') : t('knowledgeItems.detail.no');

  const sourceKey = item.source || 'upload';
  const sourceLabel =
    sourceKey === 'upload' || sourceKey === 'file'
      ? t('knowledgeItems.detail.sourceFile')
      : sourceKey === 'url' || sourceKey === 'web'
        ? t('knowledgeItems.detail.sourceUrl', { defaultValue: '网页链接' })
        : sourceKey === 'api'
          ? t('knowledgeItems.detail.sourceApi', { defaultValue: 'API' })
          : sourceKey;

  // 值域排版：16px→17px 行高 24，与参考稿的字段节奏一致。
  const valueCls =
    'm-0 text-[17px] leading-6 text-[var(--color-text-primary)]';

  return (
    <aside
      className={`flex min-h-0 flex-col border-l border-[var(--color-border-subtle)] pl-[38px] ${className}`.trim()}
      data-testid="ki-info-panel"
    >
      <div className="min-h-0 flex-1 overflow-y-auto pb-4 pr-[55px] pt-[23px]">
        <h2 className="m-0 text-[22px] font-bold leading-[30px] tracking-[0.2px] text-[var(--color-text-primary)]">
          {t('knowledgeItems.detail.metaTitle')}
        </h2>

        {/* 字段标签在这里统一降为常规字重 + 弱化色（对齐参考稿的「标签浅、值深」层级）；
            字段节拍 61px：标签 20 + 值 24 + 间距 11（补偿 Field 自带 6px gap）。 */}
        <div className="mt-[18px] flex flex-col gap-[11px] [&_label]:text-[16px] [&_label]:font-normal [&_label]:text-[var(--color-text-subtle)]">
          <Field label={t('knowledgeItems.detail.collectionId')}>
            <p className={`${valueCls} break-all font-mono`}>{item.id}</p>
          </Field>

          <Field label={t('knowledgeItems.detail.dataSource')}>
            <p className={valueCls}>{sourceLabel}</p>
          </Field>

          <Field label={t('knowledgeItems.detail.datasetName')}>
            <p className={`${valueCls} break-words`}>{item.name}</p>
          </Field>

          <Field label={t('knowledgeItems.detail.sourceSize')}>
            <p className={valueCls}>{formatSize(item.sizeBytes)}</p>
          </Field>

          <Field label={t('knowledgeItems.detail.createdAt')}>
            <p className={valueCls}>{formatDate(item.createdAt)}</p>
          </Field>

          <Field label={t('knowledgeItems.detail.updatedAt')}>
            <p className={valueCls}>{formatDate(item.updatedAt)}</p>
          </Field>

          {item.indexError ? (
            <p role="alert" className="text-xs text-[var(--color-danger-strong)] m-0">
              {item.indexError}
            </p>
          ) : null}

          <Field label={t('knowledgeItems.detail.pdfEnhanced')}>
            <p className={valueCls}>{boolValue(pdfEnhanced)}</p>
          </Field>

          <Field label={t('knowledgeItems.detail.textLength')}>
            <p className={`${valueCls} tabular-nums`}>{textLength ?? '—'}</p>
          </Field>

          <Field label={t('knowledgeItems.detail.processMode')}>
            <p className={valueCls}>{processModeLabel}</p>
          </Field>

          <Field label={t('knowledgeItems.detail.titleIndex')}>
            <p className={valueCls}>{boolValue(config?.title_index)}</p>
          </Field>

          <Field label={t('knowledgeItems.detail.imageIndex')}>
            <p className={valueCls}>{boolValue(config?.image_index)}</p>
          </Field>

          <Field label={t('knowledgeItems.detail.autoSuppIndex')}>
            <p className={valueCls}>{boolValue(config?.auto_supp_index)}</p>
          </Field>

          <Field label={t('knowledgeItems.detail.chunkSizeLabel')}>
            <p className={`${valueCls} tabular-nums`}>
              {typeof config.chunk_size === 'number' ? config.chunk_size : 512}
            </p>
          </Field>

          <Field label={t('knowledgeItems.detail.indexSize')}>
            <p className={`${valueCls} tabular-nums`}>
              {typeof config.index_size === 'number' ? config.index_size : 512}
            </p>
          </Field>

          <Field label={t('knowledgeItems.detail.collectionTags')}>
            <p className={`${valueCls} break-words`}>
              {tags.length > 0 ? tags.join(', ') : '—'}
            </p>
          </Field>
        </div>
      </div>

      <div className="shrink-0 pb-9 pr-[55px] pt-3.5">
        <UiButton
          type="button"
          variant="secondary"
          fullWidth
          leadingIcon={<Eye size={17} />}
          onClick={openOriginal}
          data-testid="view-original-content"
          className="h-14 gap-2 rounded-[10px] bg-[var(--color-surface)] text-[16px] font-normal"
        >
          {canRenderOriginal
            ? t('knowledgeItems.detail.viewOriginal')
            : t('knowledgeItems.detail.viewParsedText', {
                defaultValue: '查看解析文本',
              })}
        </UiButton>
      </div>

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
            <MarkdownText
              source={contentQuery.data?.content ?? ''}
              className="text-sm leading-[1.7]"
              testId="parsed-content"
            />
          </>
        )}
      </MobileModal>
    </aside>
  );
}
