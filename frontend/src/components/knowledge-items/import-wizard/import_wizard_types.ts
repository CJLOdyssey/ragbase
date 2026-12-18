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
> & { contextualRetrieval: boolean };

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
  };
}

export const WIZARD_STEPS: { step: WizardStep; labelKey: string }[] = [
  { step: 1, labelKey: 'knowledgeItems.wizard.steps.select' },
  { step: 2, labelKey: 'knowledgeItems.wizard.steps.config' },
  { step: 3, labelKey: 'knowledgeItems.wizard.steps.preview' },
  { step: 4, labelKey: 'knowledgeItems.wizard.steps.confirm' },
];
