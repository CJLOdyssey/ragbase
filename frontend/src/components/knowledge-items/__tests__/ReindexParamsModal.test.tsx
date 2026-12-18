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
        processing_mode: 'qa',
        chunk_condition: 'length',
      },
    });
    expect(screen.getByTestId('reindex-chunkSize')).toHaveValue(800);
    expect(screen.getByTestId('reindex-overlap')).toHaveValue(80);
    expect(screen.getByTestId('reindex-chunkLengthThreshold')).toHaveValue(1200);
    expect(screen.getByTestId('reindex-mode-qa')).toHaveAttribute('aria-checked', 'true');
  });

  it('submits every parameter the index endpoint accepts', () => {
    const { onSubmit } = renderModal();
    fireEvent.click(screen.getByTestId('reindex-mode-qa'));
    // 默认参数下自定义输入框收起，先切到自定义再改分块大小 / 重叠。
    fireEvent.click(screen.getByTestId('reindex-param-custom'));
    fireEvent.change(screen.getByTestId('reindex-chunkSize'), {
      target: { value: '1024' },
    });
    fireEvent.change(screen.getByTestId('reindex-overlap'), {
      target: { value: '128' },
    });
    fireEvent.change(screen.getByTestId('reindex-chunkLengthThreshold'), {
      target: { value: '900' },
    });
    fireEvent.click(screen.getByTestId('reindex-submit'));

    expect(onSubmit).toHaveBeenCalledWith({
      chunkSize: 1024,
      overlap: 128,
      chunkCondition: 'length',
      chunkLengthThreshold: 900,
      processingMode: 'qa',
      pdfEnhancedParsing: false,
    });
  });

  it('clamps typed numbers and rescales overlap with chunk size', () => {
    const { onSubmit } = renderModal();
    fireEvent.click(screen.getByTestId('reindex-param-custom'));
    fireEvent.change(screen.getByTestId('reindex-chunkSize'), {
      target: { value: '99999' },
    });
    expect(screen.getByTestId('reindex-chunkSize')).toHaveValue(2000);

    // 非数字输入直接忽略，不把 NaN 写回表单
    fireEvent.change(screen.getByTestId('reindex-overlap'), {
      target: { value: '' },
    });
    expect(screen.getByTestId('reindex-overlap')).toHaveValue(64);

    fireEvent.click(screen.getByTestId('reindex-submit'));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ chunkSize: 2000, overlap: 64 }),
    );
  });

  it('restores the default chunk params and hides the threshold for force mode', () => {
    renderModal({
      ...ITEM,
      parseConfig: { chunk_size: 900, overlap: 90 },
    });
    expect(screen.getByTestId('reindex-chunkLengthThreshold')).toBeTruthy();

    fireEvent.click(screen.getByText('默认'));
    // 选默认后自定义输入区收起；再次展开应回到 512 / 64
    expect(screen.queryByTestId('reindex-chunkSize')).toBeNull();
    fireEvent.click(screen.getByTestId('reindex-param-custom'));
    expect(screen.getByTestId('reindex-chunkSize')).toHaveValue(512);
    expect(screen.getByTestId('reindex-overlap')).toHaveValue(64);

    fireEvent.click(screen.getByText('原文长度大于阈值时分块'));
    fireEvent.click(screen.getByText('强制分块'));
    expect(screen.queryByTestId('reindex-chunkLengthThreshold')).toBeNull();
  });
});
