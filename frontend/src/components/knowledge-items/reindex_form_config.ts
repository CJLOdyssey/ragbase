import {
  DEFAULT_WIZARD_CONFIG,
  type WizardParserConfig,
} from './import-wizard/import_wizard_types';
import type { KnowledgeItem } from '../../types/knowledgeItems';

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
