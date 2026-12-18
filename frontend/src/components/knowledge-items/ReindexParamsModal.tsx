import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import UiButton from '@/ui/button';
import MobileModal from '../shared/MobileModal';
import ParseConfigPanel from './import-wizard/ParseConfigPanel';
import {
  DEFAULT_WIZARD_CONFIG,
  type WizardParserConfig,
} from './import-wizard/import_wizard_types';
import type { IndexParseOptions } from '../../api/client/knowledgeItems';
import type { KnowledgeItem } from '../../types/knowledgeItems';

interface ReindexParamsModalProps {
  item: KnowledgeItem;
  /** 条目没有参数快照时的兜底值（知识库当前默认参数）。 */
  fallback: WizardParserConfig;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (options: IndexParseOptions) => void;
}

function clamp(value: unknown, low: number, high: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(high, Math.max(low, Math.round(value)));
}

/**
 * 把条目上的参数快照（后端 snake_case）归一化成表单值。
 *
 * 快照只记录后端支持覆盖的字段，缺键一律回落到知识库默认值，
 * 不把「没提交过的参数」当成用户显式选择。
 */
export function toReindexFormConfig(
  item: Pick<KnowledgeItem, 'parseConfig'>,
  fallback: WizardParserConfig = DEFAULT_WIZARD_CONFIG,
): WizardParserConfig {
  const raw = item.parseConfig ?? {};
  const condition = raw.chunk_condition;
  const mode = raw.processing_mode;
  return {
    ...fallback,
    chunkSize: clamp(raw.chunk_size, 50, 2000, fallback.chunkSize),
    overlap: clamp(raw.overlap, 0, 500, fallback.overlap),
    chunkLengthThreshold: clamp(
      raw.chunk_length_threshold,
      1,
      100_000,
      fallback.chunkLengthThreshold,
    ),
    chunkCondition:
      condition === 'length' || condition === 'model_pct' || condition === 'force'
        ? condition
        : fallback.chunkCondition,
    processingMode: mode === 'qa' || mode === 'chunk' ? mode : fallback.processingMode,
    pdfEnhancedParsing:
      typeof raw.pdf_enhanced_parsing === 'boolean'
        ? raw.pdf_enhanced_parsing
        : fallback.pdfEnhancedParsing,
  };
}

/**
 * 调整训练参数 —— 与导入向导「参数设置」共用同一份 ParseConfigPanel，
 * 只是针对单个已有条目（少了选择文件那一步）。
 *
 * 只包含后端索引计划支持覆盖的字段：PDF 增强解析、处理方式、分块条件与阈值、
 * 分块大小、索引大小。提交时参数随本次索引请求下发，并写入条目快照，
 * 之后的失败重试沿用同一份设置，不再回落知识库默认值。
 */
export default function ReindexParamsModal({
  item,
  fallback,
  submitting,
  onClose,
  onSubmit,
}: ReindexParamsModalProps) {
  const { t } = useTranslation();
  const [config, setConfig] = useState<WizardParserConfig>(() =>
    toReindexFormConfig(item, fallback),
  );

  const patch = (next: Partial<WizardParserConfig>) =>
    setConfig((prev) => ({ ...prev, ...next }));

  return (
    <MobileModal
      open
      onClose={onClose}
      mode="sheet"
      align="top"
      title={t('knowledgeItems.detail.trainParams', { defaultValue: '调整训练参数' })}
      width={720}
      footer={
        <>
          <UiButton
            variant="secondary"
            onClick={onClose}
          >
            {t('common.cancel', { defaultValue: '取消' })}
          </UiButton>
          <UiButton
            variant="primary"
            disabled={submitting}
            data-testid="reindex-submit"
            onClick={() =>
              onSubmit({
                chunkSize: config.chunkSize,
                overlap: config.overlap,
                chunkCondition: config.chunkCondition,
                chunkLengthThreshold: config.chunkLengthThreshold,
                processingMode: config.processingMode,
                pdfEnhancedParsing: config.pdfEnhancedParsing,
              })
            }
          >
            {submitting
              ? t('knowledgeItems.list.indexing', { defaultValue: '索引中…' })
              : t('knowledgeItems.detail.reindexSubmit', { defaultValue: '开始索引' })}
          </UiButton>
        </>
      }
    >
      <div className="flex flex-col gap-4" data-testid="reindex-params">
        <p className="m-0 text-xs leading-5 text-[var(--color-text-muted)]">
          {t('knowledgeItems.detail.reindexHint', {
            defaultValue:
              '参数默认取该文件上次导入时的设置；改动只作用于本次索引，不会修改知识库默认值。',
          })}
        </p>
        <ParseConfigPanel config={config} onChange={patch} testIdPrefix="reindex" />
      </div>
    </MobileModal>
  );
}