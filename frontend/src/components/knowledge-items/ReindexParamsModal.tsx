import { useState } from 'react';
import { formatParseEngine } from './import-wizard/import_wizard_types';
import { useTranslation } from 'react-i18next';
import UiButton from '@/ui/button';
import { previewKnowledgeItemParse, type ParsePreviewResult } from '@/data/knowledge_items';
import MobileModal from '../shared/MobileModal';
import ParseConfigPanel from './import-wizard/ParseConfigPanel';
import {
  DEFAULT_WIZARD_CONFIG,
  toWizardParseOptions,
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
    titleIndex:
      typeof raw.title_index === 'boolean' ? raw.title_index : fallback.titleIndex,
    imageIndex:
      typeof raw.image_index === 'boolean' ? raw.image_index : fallback.imageIndex,
    paramMode:
      raw.param_mode === 'custom' || raw.param_mode === 'default'
        ? raw.param_mode
        : fallback.paramMode,
    chunkMode:
      raw.chunk_mode === 'paragraph' || raw.chunk_mode === 'length' || raw.chunk_mode === 'delimiter'
        ? raw.chunk_mode
        : fallback.chunkMode,
    paragraphDetect:
      raw.paragraph_detect === 'auto' || raw.paragraph_detect === 'off' || raw.paragraph_detect === 'force'
        ? raw.paragraph_detect
        : fallback.paragraphDetect,
    maxParagraphDepth: clamp(raw.max_paragraph_depth, 1, 9, fallback.maxParagraphDepth),
    maxChunkSize: clamp(raw.max_chunk_size, 1000, 1_000_000, fallback.maxChunkSize),
    delimiterPreset: typeof raw.delimiter_preset === 'string' ? (raw.delimiter_preset as WizardParserConfig['delimiterPreset']) : fallback.delimiterPreset,
    delimiterCustom: typeof raw.delimiter_custom === 'string' ? raw.delimiter_custom : fallback.delimiterCustom,
    indexSize: clamp(raw.index_size, 64, 616_000, fallback.indexSize),
    qaPrompt: typeof raw.qa_prompt === 'string' && raw.qa_prompt ? raw.qa_prompt : fallback.qaPrompt,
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
    <MobileModal
      open
      onClose={onClose}
      mode="sheet"
      align="top"
      title={t('knowledgeItems.detail.trainParams', { defaultValue: '调整训练参数' })}
      width={720}
      footer={
        <>
          <UiButton variant="secondary" onClick={onClose}>
            {t('common.cancel', { defaultValue: '取消' })}
          </UiButton>
          {step < 2 ? (
            <UiButton
              variant="primary"
              data-testid="reindex-next"
              onClick={goNext}
            >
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
                : t('knowledgeItems.wizard.footer.start', { defaultValue: '开始上传' })}
            </UiButton>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-5" data-testid="reindex-params">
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
                        {chunk.index !== undefined && (
                          <span>#{chunk.index}</span>
                        )}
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
      </div>
    </MobileModal>
  );
}
