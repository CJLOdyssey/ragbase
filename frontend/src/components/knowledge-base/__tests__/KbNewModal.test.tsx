import KbNewModal from '../KbNewModal';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, options?: { defaultValue?: string }) =>
      options?.defaultValue ?? _key,
  }),
}));

const emptyModels = { models: [], loading: false, error: false };

describe('KbNewModal model fields', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renames the model fields and keeps the previous labels out', async () => {
    render(
      <KbNewModal
        open
        mode="create"
        modelsState={emptyModels}
        saving={false}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />,
    );

    expect(await screen.findByText('嵌入模型')).toBeInTheDocument();
    expect(screen.getByText('语言模型')).toBeInTheDocument();
    expect(screen.queryByText('索引模型')).not.toBeInTheDocument();
    expect(screen.queryByText('文本理解模型')).not.toBeInTheDocument();
  });

  it('blocks creation and explains when no embedding model is configured', async () => {
    render(
      <KbNewModal
        open
        mode="create"
        modelsState={emptyModels}
        saving={false}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />,
    );

    expect(
      (await screen.findAllByText('请先在「API 管理」中配置嵌入模型')).length,
    ).toBeGreaterThan(0);
    expect(document.querySelector('.kb-create__embed-hint')).toBeTruthy();
    expect(screen.getByRole('button', { name: '创建' })).toBeDisabled();
  });

  it('defaults to follow-chat language model and unset image model', async () => {
    render(
      <KbNewModal
        open
        mode="create"
        modelsState={{
          models: [
            {
              id: 'bge-m3',
              label: 'bge-m3',
              provider: 'siliconflow',
              type: 'embedding',
            },
            {
              id: 'gpt-4o',
              label: 'gpt-4o',
              provider: 'openai',
              type: 'llm',
            },
          ],
          loading: false,
          error: false,
        }}
        saving={false}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />,
    );

    expect(await screen.findByText('跟随对话模型')).toBeInTheDocument();
    expect(screen.getByText('未配置')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('bge-m3')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: '语言模型' }));
    await waitFor(() =>
      expect(document.querySelectorAll('.kb-create__menu-icon')).toHaveLength(
        2,
      ),
    );
    expect(
      Array.from(document.querySelectorAll('.kb-create__menu-icon')).every(
        (icon) => icon.querySelector('svg, .v7-brand-raw'),
      ),
    ).toBe(true);
  });

  it('falls back to the project cube icon when the model has no provider', async () => {
    render(
      <KbNewModal
        open
        mode="create"
        modelsState={{
          models: [
            {
              id: 'custom-embedding',
              label: 'custom-embedding',
              provider: '',
              type: 'embedding',
            },
          ],
          loading: false,
          error: false,
        }}
        saving={false}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />,
    );

    await waitFor(() =>
      expect(screen.getByText('custom-embedding')).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole('button', { name: '嵌入模型' }));
    await waitFor(() =>
      expect(document.querySelector('.kb-create__menu-icon')).toBeTruthy(),
    );
    const option = Array.from(
      document.querySelectorAll('.kb-create__menu-item'),
    ).find((item) => item.textContent?.includes('custom-embedding'));
    expect(
      option?.querySelector('.kb-create__menu-icon .lucide-box'),
    ).toBeTruthy();
  });

  it('builds the option lists from the matching model category only', async () => {
    render(
      <KbNewModal
        open
        mode="create"
        modelsState={{
          models: [
            {
              id: 'embedding-only',
              label: 'embedding-only',
              provider: '',
              type: 'embedding',
            },
            {
              id: 'llm-only',
              label: 'llm-only',
              provider: '',
              type: 'llm',
            },
            {
              id: 'rerank-only',
              label: 'rerank-only',
              provider: '',
              type: 'rerank',
            },
          ],
          loading: false,
          error: false,
        }}
        saving={false}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />,
    );

    await waitFor(() =>
      expect(screen.getByText('embedding-only')).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole('button', { name: '嵌入模型' }));
    await waitFor(() =>
      expect(document.querySelector('.kb-create__menu-item')).toBeTruthy(),
    );
    let labels = Array.from(
      document.querySelectorAll('.kb-create__menu-label'),
    ).map((node) => node.textContent);
    expect(labels).toContain('embedding-only');
    expect(labels).not.toContain('llm-only');
    expect(labels).not.toContain('rerank-only');

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() =>
      expect(document.querySelector('.kb-create__menu-item')).toBeNull(),
    );

    fireEvent.click(screen.getByRole('button', { name: '语言模型' }));
    await waitFor(() =>
      expect(document.querySelector('.kb-create__menu-item')).toBeTruthy(),
    );
    labels = Array.from(
      document.querySelectorAll('.kb-create__menu-label'),
    ).map((node) => node.textContent);
    expect(labels).toContain('跟随对话模型');
    expect(labels).toContain('llm-only');
    expect(labels).not.toContain('embedding-only');
    expect(labels).not.toContain('rerank-only');
  });

  it('uses the brand glyph for the selected embedding model', async () => {
    render(
      <KbNewModal
        open
        mode="create"
        modelsState={{
          models: [
            {
              id: 'bge-m3',
              label: 'bge-m3',
              provider: 'siliconflow',
              type: 'embedding',
            },
          ],
          loading: false,
          error: false,
        }}
        saving={false}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />,
    );

    await waitFor(() =>
      expect(
        document.querySelectorAll('.kb-create__model-icon.is-brand'),
      ).toHaveLength(3),
    );
    const embedIcon = document.querySelectorAll('.kb-create__model-icon')[0];
    expect(embedIcon?.querySelector('.v6-mark')).toBeTruthy();
  });
});
