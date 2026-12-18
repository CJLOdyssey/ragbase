import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import UiButton from '@/ui/button';
import UiField from '@/ui/field';
import UiInput from '@/ui/input';
import UiSwitch from '@/ui/switch';
import { Sparkles } from '@/components/icons/modules';
import MobileModal from '../shared/MobileModal';
import ChunkConditionSelect from './import-wizard/chunk_condition_select';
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
 * 调整训练参数 —— 重建索引前改这一份文件的解析参数。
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

  const numberField = (key: 'chunkSize' | 'overlap', min: number, max: number) => (
    <UiInput
      type="number"
      min={min}
      max={max}
      value={String(config[key])}
      data-testid={`reindex-${key}`}
      onChange={(event) => {
        const parsed = Number.parseInt(event.target.value, 10);
        if (Number.isNaN(parsed)) return;
        patch({ [key]: Math.min(max, Math.max(min, parsed)) });
      }}
      className="w-32 px-3 py-2 rounded-md text-sm bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-primary)] outline-none focus:border-[var(--color-accent)]"
    />
  );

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
            className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md text-sm font-medium cursor-pointer border-none transition-colors duration-150 bg-[var(--color-surface-raised)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)]"
            onClick={onClose}
          >
            {t('common.cancel', { defaultValue: '取消' })}
          </UiButton>
          <UiButton
            className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md text-sm font-medium cursor-pointer border-none transition-colors duration-150 bg-[var(--color-accent)] text-white hover:opacity-90 disabled:opacity-60"
            disabled={submitting}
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
            data-testid="reindex-submit"
          >
            {submitting
              ? t('knowledgeItems.list.indexing', { defaultValue: '索引中…' })
              : t('knowledgeItems.detail.reindexSubmit', { defaultValue: '开始索引' })}
          </UiButton>
        </>
      }
    >
      <div className="flex flex-col gap-5" data-testid="reindex-params">
        <p className="m-0 text-xs leading-5 text-[var(--color-text-muted)]">
          {t('knowledgeItems.detail.reindexHint', {
            defaultValue:
              '参数默认取该文件上次导入时的设置；改动只作用于本次索引，不会修改知识库默认值。',
          })}
        </p>

        <section className="flex items-start justify-between gap-4 rounded-lg border border-[var(--color-border)] px-4 py-3">
          <div className="flex flex-col gap-1">
            <span className="flex items-center gap-1.5 text-sm font-medium text-[var(--color-text-primary)]">
              <Sparkles size={14} aria-hidden="true" />
              {t('knowledgeItems.wizard.config.pdfEnhanced', {
                defaultValue: 'PDF 增强解析',
              })}
            </span>
            <span className="text-xs text-[var(--color-text-muted)]">
              {t('knowledgeItems.wizard.config.pdfEnhancedHint', {
                defaultValue:
                  '对扫描件/图片版 PDF 走 OCR 解析，耗时更长但能保留完整正文',
              })}
            </span>
          </div>
          <UiSwitch
            checked={config.pdfEnhancedParsing}
            onCheckedChange={(checked) => patch({ pdfEnhancedParsing: checked })}
            aria-label={t('knowledgeItems.detail.pdfEnhanced', {
              defaultValue: 'PDF 增强解析',
            })}
            data-testid="reindex-pdfEnhanced"
          />
        </section>

        <UiField
          label={t('knowledgeItems.wizard.config.processingMode', {
            defaultValue: '处理方式',
          })}
          help={t('knowledgeItems.wizard.config.processingModeHint', {
            defaultValue:
              '分块存储按段落切分；问答对提取会让模型把分块改写成 Q/A，检索更贴口语提问',
          })}
        >
          <div className="flex gap-2" role="radiogroup">
            {(
              [
                ['chunk', t('knowledgeItems.dataset.modeChunk', { defaultValue: '分块存储' })],
                ['qa', t('knowledgeItems.dataset.modeQa', { defaultValue: '问答对提取' })],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={config.processingMode === value}
                data-testid={`reindex-mode-${value}`}
                onClick={() => patch({ processingMode: value })}
                className={`h-9 rounded-lg border px-4 text-sm transition-colors ${
                  config.processingMode === value
                    ? 'border-[var(--color-accent)] bg-[var(--color-surface-hover)] text-[var(--color-text-primary)] font-medium'
                    : 'border-[var(--color-border)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </UiField>

        <UiField
          label={t('knowledgeItems.wizard.config.chunkCondition', {
            defaultValue: '分块条件',
          })}
        >
          <div className="flex flex-wrap items-center gap-2">
            <ChunkConditionSelect
              value={config.chunkCondition}
              onChange={(next) => patch({ chunkCondition: next })}
              options={[
                {
                  value: 'length',
                  label: t('knowledgeItems.wizard.config.conditionLength', {
                    defaultValue: '原文长度大于阈值时分块',
                  }),
                },
                {
                  value: 'model_pct',
                  label: t('knowledgeItems.wizard.config.conditionModelPct', {
                    defaultValue: '超过模型上下文 70% 时分块',
                  }),
                },
                {
                  value: 'force',
                  label: t('knowledgeItems.wizard.config.conditionForce', {
                    defaultValue: '强制分块',
                  }),
                },
              ]}
            />
            {config.chunkCondition === 'length' && (
              <UiInput
                type="number"
                min={1}
                max={100000}
                value={String(config.chunkLengthThreshold)}
                data-testid="reindex-chunkLengthThreshold"
                onChange={(event) => {
                  const parsed = Number.parseInt(event.target.value, 10);
                  if (Number.isNaN(parsed)) return;
                  patch({
                    chunkLengthThreshold: Math.min(100000, Math.max(1, parsed)),
                  });
                }}
                className="w-28 px-3 py-2 rounded-md text-sm bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-primary)] outline-none focus:border-[var(--color-accent)]"
              />
            )}
          </div>
        </UiField>

        <section className="flex flex-col gap-3 rounded-lg border border-[var(--color-border)] px-4 py-3">
          <span className="text-sm font-medium text-[var(--color-text-secondary)]">
            {t('knowledgeItems.wizard.config.chunkParams', {
              defaultValue: '分块处理参数',
            })}
          </span>
          <div className="flex gap-2" role="radiogroup">
            {(
              [
                ['default', t('knowledgeItems.wizard.config.paramDefault', { defaultValue: '默认' })],
                ['custom', t('knowledgeItems.wizard.config.paramCustom', { defaultValue: '自定义' })],
              ] as const
            ).map(([value, label]) => {
              const isCustom = config.chunkSize !== 512 || config.overlap !== 64;
              const active = value === 'custom' ? isCustom : !isCustom;
              return (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() =>
                    patch(
                      value === 'default'
                        ? { chunkSize: 512, overlap: 64 }
                        : { chunkSize: config.chunkSize, overlap: config.overlap },
                    )
                  }
                  className={`h-8 rounded-md border px-3 text-sm transition-colors ${
                    active
                      ? 'border-[var(--color-accent)] text-[var(--color-text-primary)] font-medium'
                      : 'border-[var(--color-border)] text-[var(--color-text-secondary)]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-6">
            <UiField
              label={t('knowledgeItems.detail.chunkSizeLabel', {
                defaultValue: '分块大小',
              })}
              help={t('knowledgeItems.wizard.config.chunkSizeHint', {
                defaultValue: '50 – 2000，中文按字符计',
              })}
            >
              {numberField('chunkSize', 50, 2000)}
            </UiField>
            <UiField
              label={t('knowledgeItems.detail.indexSize', {
                defaultValue: '索引大小',
              })}
              help={t('knowledgeItems.wizard.config.overlapHint', {
                defaultValue: '0 – 500，相邻分块的重叠量',
              })}
            >
              {numberField('overlap', 0, 500)}
            </UiField>
          </div>
        </section>
      </div>
    </MobileModal>
  );
}
