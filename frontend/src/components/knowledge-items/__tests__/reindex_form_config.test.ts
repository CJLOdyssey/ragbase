import { describe, expect, it } from 'vitest';
import type { KnowledgeItem } from '../../../types/knowledgeItems';
import { DEFAULT_WIZARD_CONFIG } from '../import-wizard/import_wizard_types';
import { toReindexFormConfig } from '../reindex_form_config';

const ITEM: KnowledgeItem = {
  id: 'a1',
  name: 'handbook.pdf',
  knowledgeItemType: 'document',
  knowledgeBaseId: 'kb-1',
  sizeBytes: 2048,
  usageCount: 1,
  indexed: false,
  tags: [],
};

describe('toReindexFormConfig', { tags: ['unit'] }, () => {
  it('falls back to defaults when the item has no snapshot', () => {
    expect(toReindexFormConfig(ITEM)).toEqual(DEFAULT_WIZARD_CONFIG);
  });

  it('restores title/image switches and explicit default param mode', () => {
    const config = toReindexFormConfig(
      {
        ...ITEM,
        parseConfig: {
          title_index: true,
          image_index: true,
          param_mode: 'default',
        },
      },
      { ...DEFAULT_WIZARD_CONFIG, titleIndex: false, imageIndex: false, paramMode: 'custom' },
    );
    expect(config.titleIndex).toBe(true);
    expect(config.imageIndex).toBe(true);
    expect(config.paramMode).toBe('default');
  });

  it('keeps fallback switches when snapshot has no enhancement keys', () => {
    const config = toReindexFormConfig(
      { ...ITEM, parseConfig: { chunk_size: 800 } },
      { ...DEFAULT_WIZARD_CONFIG, titleIndex: true, imageIndex: true },
    );
    expect(config.titleIndex).toBe(true);
    expect(config.imageIndex).toBe(true);
  });

  it('clamps out-of-range values and ignores unknown enum members', () => {
    const config = toReindexFormConfig({
      ...ITEM,
      parseConfig: {
        chunk_size: 9999,
        overlap: -5,
        chunk_condition: 'unknown',
        processing_mode: 'weird',
        pdf_enhanced_parsing: 'yes',
      },
    });
    expect(config.chunkSize).toBe(2000);
    expect(config.overlap).toBe(0);
    expect(config.chunkCondition).toBe(DEFAULT_WIZARD_CONFIG.chunkCondition);
    expect(config.processingMode).toBe(DEFAULT_WIZARD_CONFIG.processingMode);
    expect(config.pdfEnhancedParsing).toBe(DEFAULT_WIZARD_CONFIG.pdfEnhancedParsing);
  });
});
