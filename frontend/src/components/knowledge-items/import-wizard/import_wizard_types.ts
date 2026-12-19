import type { KbParserConfig, ParserConfigForm } from '@/api/client/knowledgeBases';
import type { ParsePreviewResult } from '@/api/client/knowledgeItems';
import type { KnowledgeItem } from '../../../types/knowledgeItems';

export type WizardStep = 1 | 2 | 3 | 4;

export type WizardUploadStatus = 'uploading' | 'uploaded' | 'failed';
export type WizardIndexStatus = 'waiting' | 'indexing' | 'done' | 'failed' | 'skipped' | 'canceled';
export type WizardPreviewStatus = 'idle' | 'loading' | 'ready' | 'error';

/** 向导内单个文件的全部状态（上传 → 预览 → 索引）。 */
export interface WizardFileEntry {
  /** 前端本地 id（上传前就存在，用于列表 key 与删除）。 */
  uid: string;
  /**
   * 原始 File 对象；断点续填恢复出来的条目没有本地文件句柄
   * （已上传成功，不再需要重传），因此可缺省。
   */
  file?: File;
  name: string;
  size: number;
  uploadStatus: WizardUploadStatus;
  uploadProgress: number;
  uploadError?: string;
  /** 上传成功后的知识条目记录（后续 assign / preview / index 都用它）。 */
  item?: KnowledgeItem;
  previewStatus: WizardPreviewStatus;
  preview?: ParsePreviewResult;
  previewError?: string;
  indexStatus: WizardIndexStatus;
  indexError?: string;
  /** 索引进度百分比（来自 progress 轮询）。 */
  indexPercentage?: number;
}

/** 向导里可编辑的解析参数（camelCase，与 ParserConfigForm 对齐）。 */
export const DEFAULT_QA_PROMPT = [
  '<Context></Context> 标记中是一段文本，学习和分析它，并整理学习成果：',
  '- 提出问题并给出每个问题的答案。',
  '- 答案需详细完整，尽可能保留原文描述，可以适当扩展答案描述。',
  '- 答案可以包含普通文字、链接、代码、表格、公示、媒体链接等 Markdown 元素。',
  '- 最多提出 50 个问题。',
  '- 生成的问题和答案和源文本语言相同。',
  '',
  '请按以下格式整理学习成果：',
  '<Context>',
  '文本',
  '</Context>',
  'Q1: 问题。',
  'A1: 答案。',
  'Q2:',
  'A2:',
  '',
  '------',
  '',
  '我们开始吧！',
  '',
  '<Context>',
  '{{text}}',
  '</Context>',
].join('\n');

export type WizardParserConfig = Required<
  Pick<
    ParserConfigForm,
    | 'chunkSize'
    | 'overlap'
    | 'pdfEnhancedParsing'
    | 'processingMode'
    | 'chunkCondition'
    | 'chunkLengthThreshold'
    | 'titleIndex'
    | 'imageIndex'
    | 'autoSuppIndex'
  >
> & {
  contextualRetrieval: boolean;
  paramMode: 'default' | 'custom';
  chunkMode: 'paragraph' | 'length' | 'delimiter';
  paragraphDetect: 'auto' | 'off' | 'force';
  maxParagraphDepth: number;
  maxChunkSize: number;
  delimiterPreset:
    | 'none'
    | 'br1'
    | 'br2'
    | 'period'
    | 'excl'
    | 'quest'
    | 'semi'
    | 'ellipsis'
    | 'custom';
  delimiterCustom: string;
  indexSize: number;
  qaPrompt: string;
};

export const DEFAULT_WIZARD_CONFIG: WizardParserConfig = {
  chunkSize: 512,
  overlap: 64,
  pdfEnhancedParsing: false,
  processingMode: 'chunk',
  chunkCondition: 'length',
  chunkLengthThreshold: 1000,
  titleIndex: false,
  imageIndex: false,
  autoSuppIndex: false,
  contextualRetrieval: false,
  paramMode: 'default',
  chunkMode: 'paragraph',
  paragraphDetect: 'off',
  maxParagraphDepth: 5,
  maxChunkSize: 8000,
  delimiterPreset: 'none',
  delimiterCustom: '',
  indexSize: 512,
  qaPrompt: DEFAULT_QA_PROMPT,
};

/**
 * 把知识库当前 parserConfig 归一化成向导表单（缺键用默认值兜底）。
 *
 * 知识库接口返回的 parserConfig 是后端的 snake_case 原样 dict，
 * 而表单与写入接口用 camelCase，这里做一次显式转换。
 */
export function toWizardConfig(
  raw: KbParserConfig | null | undefined,
): WizardParserConfig {
  if (!raw) return { ...DEFAULT_WIZARD_CONFIG };
  return {
    chunkSize: raw.chunk_size ?? DEFAULT_WIZARD_CONFIG.chunkSize,
    overlap: raw.overlap ?? DEFAULT_WIZARD_CONFIG.overlap,
    pdfEnhancedParsing:
      raw.pdf_enhanced_parsing ?? DEFAULT_WIZARD_CONFIG.pdfEnhancedParsing,
    processingMode: raw.processing_mode ?? DEFAULT_WIZARD_CONFIG.processingMode,
    chunkCondition: raw.chunk_condition ?? DEFAULT_WIZARD_CONFIG.chunkCondition,
    chunkLengthThreshold:
      raw.chunk_length_threshold ?? DEFAULT_WIZARD_CONFIG.chunkLengthThreshold,
    titleIndex: raw.title_index ?? DEFAULT_WIZARD_CONFIG.titleIndex,
    imageIndex: raw.image_index ?? DEFAULT_WIZARD_CONFIG.imageIndex,
    autoSuppIndex: raw.auto_supp_index ?? DEFAULT_WIZARD_CONFIG.autoSuppIndex,
    contextualRetrieval:
      raw.contextual_retrieval ?? DEFAULT_WIZARD_CONFIG.contextualRetrieval,
    paramMode: raw.param_mode ?? DEFAULT_WIZARD_CONFIG.paramMode,
    chunkMode: raw.chunk_mode ?? DEFAULT_WIZARD_CONFIG.chunkMode,
    paragraphDetect: raw.paragraph_detect ?? DEFAULT_WIZARD_CONFIG.paragraphDetect,
    maxParagraphDepth:
      raw.max_paragraph_depth ?? DEFAULT_WIZARD_CONFIG.maxParagraphDepth,
    maxChunkSize: raw.max_chunk_size ?? DEFAULT_WIZARD_CONFIG.maxChunkSize,
    delimiterPreset: (raw.delimiter_preset as WizardParserConfig['delimiterPreset']) ??
      DEFAULT_WIZARD_CONFIG.delimiterPreset,
    delimiterCustom: raw.delimiter_custom ?? DEFAULT_WIZARD_CONFIG.delimiterCustom,
    indexSize: raw.index_size ?? DEFAULT_WIZARD_CONFIG.indexSize,
    qaPrompt: raw.qa_prompt || DEFAULT_WIZARD_CONFIG.qaPrompt,
  };
}

export const WIZARD_STEPS: { step: WizardStep; labelKey: string }[] = [
  { step: 1, labelKey: 'knowledgeItems.wizard.steps.select' },
  { step: 2, labelKey: 'knowledgeItems.wizard.steps.config' },
  { step: 3, labelKey: 'knowledgeItems.wizard.steps.preview' },
  { step: 4, labelKey: 'knowledgeItems.wizard.steps.confirm' },
];

/** 把向导表单转成预览 / 索引接口的请求参数（与后端 ParsePreviewIn 的 camelCase 对齐）。 */
export function toWizardParseOptions(
  config: WizardParserConfig,
): Record<string, unknown> {
  return {
    chunkSize: config.chunkSize,
    overlap: config.overlap,
    chunkCondition: config.chunkCondition,
    chunkLengthThreshold: config.chunkLengthThreshold,
    processingMode: config.processingMode,
    pdfEnhancedParsing: config.pdfEnhancedParsing,
    titleIndex: config.titleIndex,
    autoSuppIndex: config.processingMode === 'chunk' ? config.autoSuppIndex : false,
    imageIndex: config.processingMode === 'chunk' ? config.imageIndex : false,
    paramMode: config.paramMode,
    chunkMode: config.chunkMode,
    paragraphDetect: config.paragraphDetect,
    maxParagraphDepth: config.maxParagraphDepth,
    maxChunkSize: config.maxChunkSize,
    delimiterPreset: config.delimiterPreset,
    delimiterCustom: config.delimiterCustom,
    indexSize: config.indexSize,
    qaPrompt: config.processingMode === 'qa' ? config.qaPrompt : '',
  };
}

const PARSE_ENGINE_LABELS: Record<string, string> = {
  'pdf-text': 'PDF 文本层',
  'pdf-ocr': 'PDF OCR',
  docx: 'DOCX 结构化',
  xlsx: 'XLSX 表格',
  pptx: 'PPTX 结构化',
  'legacy-office': '旧版 Office',
  html: 'HTML 文本',
  ipynb: 'Notebook',
  text: '文本提取',
};

/** 将后端 parseEngine 标签格式化为可读文案。 */
export function formatParseEngine(engine?: string): string {
  if (!engine) return '';
  const suffix = '+image-ocr';
  const hasImageOcr = engine.endsWith(suffix);
  const base = hasImageOcr ? engine.slice(0, -suffix.length) : engine;
  const label = PARSE_ENGINE_LABELS[base] ?? base;
  return hasImageOcr ? `${label} + 图片 OCR` : label;
}
