import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TestProviders } from '../../../test/setup';
import type { KnowledgeItem } from '../../../types/knowledgeItems';
import { DEFAULT_WIZARD_CONFIG } from '../import-wizard/import_wizard_types';
import ReindexParamsModal, { toReindexFormConfig } from '../ReindexParamsModal';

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

function renderModal(
  item: KnowledgeItem = ITEM,
  fallback = DEFAULT_WIZARD_CONFIG,
  onSubmit = vi.fn(),
) {
  render(
    <TestProviders>
      <ReindexParamsModal
        item={item}
        fallback={fallback}
        submitting={false}
        onClose={() => {}}
        onSubmit={onSubmit}
      />
    </TestProviders>,
  );
  return { onSubmit };
}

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

describe('ReindexParamsModal', { tags: ['unit'] }, () => {
  it('prefills the form from the saved snapshot', () => {
    renderModal({
      ...ITEM,
      parseConfig: {
        chunk_size: 800,
        overlap: 80,
        chunk_length_threshold: 1200,
        pdf_enhanced_parsing: true,
        processing_mode: 'chunk',
        chunk_condition: 'length',
        param_mode: 'custom',
        chunk_mode: 'length',
        max_chunk_size: 9000,
        index_size: 1024,
      },
    });
    expect(screen.getByTestId('reindex-chunkLengthThreshold')).toHaveValue(1200);
    expect(screen.getByTestId('reindex-maxChunkSize')).toHaveValue(9000);
    expect(screen.getByTestId('reindex-param-custom')).toHaveAttribute('aria-checked', 'true');
  });

  it('submits every parameter the index endpoint accepts', () => {
    const { onSubmit } = renderModal();
    fireEvent.change(screen.getByTestId('reindex-chunkLengthThreshold'), {
      target: { value: '900' },
    });
    fireEvent.click(screen.getByTestId('reindex-mode-qa'));
    fireEvent.click(screen.getByTestId('reindex-param-custom'));
    fireEvent.click(screen.getByTestId('reindex-chunkMode-length'));
    fireEvent.change(screen.getByTestId('reindex-maxChunkSize'), {
      target: { value: '1024' },
    });
    fireEvent.click(screen.getByTestId('reindex-next'));
    fireEvent.click(screen.getByTestId('reindex-next'));
    expect(screen.getByTestId('reindex-confirm')).toBeTruthy();
    fireEvent.click(screen.getByTestId('reindex-submit'));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        processingMode: 'qa',
        paramMode: 'custom',
        chunkMode: 'length',
        maxChunkSize: 1024,
        chunkLengthThreshold: 900,
      }),
    );
  });

  it('rejects out-of-range values and keeps the previous value', () => {
    renderModal();
    fireEvent.click(screen.getByTestId('reindex-param-custom'));
    fireEvent.change(screen.getByTestId('reindex-maxChunkSize'), {
      target: { value: '999' },
    });
    expect(screen.getByText('最大分块大小需在 1000 ~ 1000000 之间')).toBeTruthy();
    expect(screen.getByTestId('reindex-maxChunkSize')).toHaveValue(8000);
  });

  it('hides the threshold for force mode and switches chunk modes', () => {
    renderModal({
      ...ITEM,
      parseConfig: { chunk_size: 900, overlap: 90, param_mode: 'custom' },
    });
    expect(screen.getByTestId('reindex-chunkLengthThreshold')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /原文长度大于/ }));
    fireEvent.click(screen.getByRole('option', { name: '强制分块' }));
    expect(screen.queryByTestId('reindex-chunkLengthThreshold')).toBeNull();
    fireEvent.click(screen.getByText('按指定分割符分块'));
    expect(screen.getByTestId('reindex-delimiterPreset')).toBeTruthy();
  });
});
