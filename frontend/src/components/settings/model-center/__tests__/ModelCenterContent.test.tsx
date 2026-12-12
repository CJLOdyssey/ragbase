import type { KeyItem } from '../../../../api/client/keys';
import { expectNoA11yViolations } from '../../../../test/a11y-setup';
import { TestProviders } from '../../../../test/setup';
import ModelCenterContent from '../ModelCenterContent';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiMocks = vi.hoisted(() => ({
  listKeys: vi.fn(),
  createKey: vi.fn(),
  updateKey: vi.fn(),
  deleteKey: vi.fn(),
  setModelEnabled: vi.fn(),
  testKeyConnection: vi.fn(),
  fetchModelsFromProvider: vi.fn(),
  fetchModelsFromKey: vi.fn(),
  getKeyUsageDaily: vi.fn(),
  listProviders: vi.fn(),
  isKeyUsable: vi.fn(
    (key: KeyItem) =>
      key.is_active && !key.decryption_error && key.status !== 'decrypt_failed',
  ),
}));

vi.mock('../../../../api/client/keys', () => apiMocks);
vi.mock('../../../../api/client/providers', () => ({
  listProviders: apiMocks.listProviders,
}));

const KEY_OPENAI: KeyItem = {
  id: 'k-openai',
  provider: 'openai',
  capabilities: ['llm'],
  label: 'OpenAI 主',
  key_masked: 'sk-...1234',
  base_url: '',
  models: ['gpt-4o', 'gpt-4o-mini'],
  model_types: { 'gpt-4o': 'llm', 'gpt-4o-mini': 'llm' },
  is_active: true,
  is_default: true,
  last_used_at: null,
  created_at: '2026-10-05T00:00:00Z',
};

const KEY_DEEPSEEK: KeyItem = {
  id: 'k-deepseek',
  provider: 'deepseek',
  capabilities: ['llm'],
  label: 'DeepSeek 团队',
  key_masked: 'sk-...uv4',
  base_url: 'https://api.deepseek.com/v1',
  models: ['deepseek-chat'],
  model_types: { 'deepseek-chat': 'llm' },
  is_active: true,
  is_default: false,
  last_used_at: null,
  created_at: '2026-03-02T00:00:00Z',
};

function localToday(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function renderModal() {
  return render(
    <TestProviders>
      <ModelCenterContent />
    </TestProviders>,
  );
}

describe('ModelCenterContent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiMocks.listKeys.mockResolvedValue([KEY_OPENAI, KEY_DEEPSEEK]);
    apiMocks.listProviders.mockResolvedValue({
      openai: {
        name: 'OpenAI',
        base_url: '',
        capabilities: ['chat'],
        docs_url: null,
      },
      deepseek: {
        name: 'DeepSeek',
        base_url: 'https://api.deepseek.com/v1',
        capabilities: ['chat'],
        docs_url: null,
      },
    });
    apiMocks.getKeyUsageDaily.mockResolvedValue({
      from: localToday(),
      to: localToday(),
      total_requests: 10,
      total_tokens: 100,
      days: [{ date: localToday(), requests: 10, tokens: 100 }],
    });
    apiMocks.createKey.mockResolvedValue(KEY_DEEPSEEK);
    apiMocks.updateKey.mockResolvedValue(KEY_OPENAI);
    apiMocks.deleteKey.mockResolvedValue(undefined);
    apiMocks.setModelEnabled.mockImplementation(
      async (id: string, model: string, enabled: boolean) => ({
        id,
        model,
        enabled,
        advanced_config: {
          [model]: {
            caps: ['tools'],
            context: { input: '128K', output: '16K' },
            params: {},
            enabled,
          },
        },
      }),
    );
    apiMocks.testKeyConnection.mockResolvedValue({
      success: true,
      message: '连接正常',
    });
    apiMocks.fetchModelsFromProvider.mockResolvedValue({
      success: true,
      models: ['deepseek-chat', 'deepseek-reasoner'],
      types: { 'deepseek-chat': 'llm', 'deepseek-reasoner': 'llm' },
    });
    apiMocks.fetchModelsFromKey.mockResolvedValue({
      success: true,
      models: ['gpt-4o', 'gpt-4o-mini', 'o3'],
      types: { 'gpt-4o': 'llm', 'gpt-4o-mini': 'llm', o3: 'reasoning' },
    });
  });

  it('renders model rows with key and provider columns but no key tab', async () => {
    renderModal();
    expect(await screen.findByText('gpt-4o')).toBeInTheDocument();
    expect(screen.getByText('gpt-4o-mini')).toBeInTheDocument();
    expect(screen.getByText('deepseek-chat')).toBeInTheDocument();
    expect(screen.getByText('密钥')).toBeInTheDocument();
    expect(screen.getByText('供应商')).toBeInTheDocument();
    expect(screen.getAllByText('状态').length).toBeGreaterThan(0);
    expect(screen.getAllByText('已启用').length).toBeGreaterThan(0);
    expect(screen.getAllByText('OpenAI').length).toBeGreaterThan(0);
    expect(screen.getAllByText('DeepSeek').length).toBeGreaterThan(0);
    // 密钥归属：列表直接显示密钥名称，避免同供应商多把钥匙时无法分辨。
    expect(screen.getAllByText('OpenAI 主').length).toBeGreaterThan(0);
    expect(screen.getAllByText('DeepSeek 团队').length).toBeGreaterThan(0);
    expect(screen.queryByRole('tab', { name: /密钥/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    expect(screen.queryByText('密钥名称')).not.toBeInTheDocument();
  });

  it('toggles enabled state from the status column', async () => {
    const disabledDeepSeek: KeyItem = {
      ...KEY_DEEPSEEK,
      advanced_config: {
        'deepseek-chat': {
          caps: ['tools'],
          context: { input: '128K', output: '16K' },
          params: {},
          enabled: false,
        },
      },
    };
    apiMocks.listKeys.mockResolvedValue([KEY_OPENAI, disabledDeepSeek]);
    renderModal();
    await screen.findByText('deepseek-chat');

    const row = screen.getByText('deepseek-chat').closest('.v6-row') as HTMLElement;
    expect(within(row).getByText('已禁用')).toBeInTheDocument();
    fireEvent.click(
      within(row).getByRole('button', { name: '启用 deepseek-chat' }),
    );

    await waitFor(() => {
      expect(apiMocks.setModelEnabled).toHaveBeenCalledWith(
        'k-deepseek',
        'deepseek-chat',
        true,
      );
    });
    await waitFor(() => {
      expect(
        within(row).getByRole('button', { name: '禁用 deepseek-chat' }),
      ).toBeInTheDocument();
    });
    expect(
      screen.getByRole('button', { name: '禁用 gpt-4o' }),
    ).toBeInTheDocument();
  });

  it('filters models by enabled status', async () => {
    const disabledDeepSeek: KeyItem = {
      ...KEY_DEEPSEEK,
      advanced_config: {
        'deepseek-chat': {
          caps: ['tools'],
          context: { input: '128K', output: '16K' },
          params: {},
          enabled: false,
        },
      },
    };
    apiMocks.listKeys.mockResolvedValue([KEY_OPENAI, disabledDeepSeek]);
    renderModal();
    await screen.findByText('gpt-4o');

    fireEvent.click(screen.getByRole('button', { name: /^状态/ }));
    const pop = document.querySelector('.ui-filter-pop') as HTMLElement;
    fireEvent.click(within(pop).getByRole('option', { name: /已禁用/ }));

    await waitFor(() => {
      expect(screen.queryByText('gpt-4o')).not.toBeInTheDocument();
    });
    expect(screen.getByText('deepseek-chat')).toBeInTheDocument();
  });

  it('filters models by their owning key', async () => {
    renderModal();
    await screen.findByText('gpt-4o');

    const trigger = screen.getByRole('button', { name: '密钥' });
    expect(trigger).toHaveTextContent('全部密钥');
    fireEvent.click(trigger);

    const pop = document.querySelector('.ui-filter-pop') as HTMLElement;
    fireEvent.click(within(pop).getByRole('option', { name: /DeepSeek 团队/ }));

    await waitFor(() => {
      expect(screen.queryByText('gpt-4o')).not.toBeInTheDocument();
    });
    expect(screen.queryByText('gpt-4o-mini')).not.toBeInTheDocument();
    expect(screen.getByText('deepseek-chat')).toBeInTheDocument();
    expect(trigger).toHaveTextContent('DeepSeek 团队');
  });

  it('filters models by provider alone, without choosing a model', async () => {    renderModal();
    await screen.findByText('gpt-4o');

    const trigger = screen.getByRole('button', { name: '模型提供商' });
    expect(trigger).toHaveTextContent('全部供应商');
    fireEvent.click(trigger);

    const pop = document.querySelector('.ui-filter-pop') as HTMLElement;
    expect(pop).toBeTruthy();
    // 分组沿用项目原有分类：openai / deepseek 均属于「直连供应商」。
    expect(within(pop).getByText('直连供应商')).toBeInTheDocument();
    expect(within(pop).getByRole('option', { name: /全部供应商/ })).toBeInTheDocument();

    fireEvent.click(within(pop).getByRole('option', { name: /DeepSeek/ }));

    await waitFor(() => {
      expect(screen.queryByText('gpt-4o')).not.toBeInTheDocument();
    });
    expect(screen.queryByText('gpt-4o-mini')).not.toBeInTheDocument();
    expect(screen.getByText('deepseek-chat')).toBeInTheDocument();
    expect(trigger).toHaveTextContent('DeepSeek');
    expect(document.querySelector('.ui-filter-pop')).toBeNull();
  });

  it('resets the provider filter by choosing 全部供应商', async () => {
    renderModal();
    await screen.findByText('gpt-4o');

    const trigger = screen.getByRole('button', { name: '模型提供商' });
    fireEvent.click(trigger);
    fireEvent.click(
      within(document.querySelector('.ui-filter-pop') as HTMLElement).getByRole(
        'option',
        { name: /DeepSeek/ },
      ),
    );
    await waitFor(() => {
      expect(screen.queryByText('gpt-4o')).not.toBeInTheDocument();
    });

    fireEvent.click(trigger);
    fireEvent.click(
      within(document.querySelector('.ui-filter-pop') as HTMLElement).getByRole(
        'option',
        { name: /全部供应商/ },
      ),
    );
    await waitFor(() => {
      expect(screen.getByText('gpt-4o')).toBeInTheDocument();
    });
    expect(screen.getByText('gpt-4o-mini')).toBeInTheDocument();
    expect(screen.getByText('deepseek-chat')).toBeInTheDocument();
    expect(trigger).toHaveTextContent('全部供应商');
  });

  it('searches provider options without losing the project grouping', async () => {
    renderModal();
    await screen.findByText('gpt-4o');

    fireEvent.click(screen.getByRole('button', { name: '模型提供商' }));
    const pop = document.querySelector('.ui-filter-pop') as HTMLElement;
    fireEvent.change(screen.getByPlaceholderText('搜索供应商'), {
      target: { value: 'deep' },
    });

    expect(within(pop).getByRole('option', { name: /DeepSeek/ })).toBeInTheDocument();
    expect(within(pop).queryByRole('option', { name: /OpenAI/ })).not.toBeInTheDocument();
    // 搜索时分组标题隐藏，避免与过滤结果错位。
    expect(within(pop).queryByText('直连供应商')).not.toBeInTheDocument();
  });

  it('shows solo default labels on all three model-center filters', async () => {
    renderModal();
    await screen.findByText('gpt-4o');

    expect(screen.getByRole('button', { name: '模型提供商' })).toHaveTextContent('全部供应商');
    expect(screen.getByRole('button', { name: '模型类型' })).toHaveTextContent('全部类型');
    expect(screen.getByRole('button', { name: '状态' })).toHaveTextContent('全部状态');
  });

  it('passes axe on the default model view', async () => {
    renderModal();
    await screen.findByText('gpt-4o');
    const root = document.querySelector('.mc7-root');
    expect(root).toBeTruthy();
    await expectNoA11yViolations(root as HTMLElement);
  });

  it('passes axe on the usage view', async () => {
    renderModal();
    await screen.findByText('gpt-4o');
    fireEvent.click(screen.getByRole('tab', { name: /用量/ }));
    await waitFor(() => expect(apiMocks.getKeyUsageDaily).toHaveBeenCalled());
    await expectNoA11yViolations(
      document.querySelector('.mc7-root') as HTMLElement,
    );
  });

  it('passes axe on the add-model dialog', async () => {
    renderModal();
    await screen.findByText('gpt-4o');
    fireEvent.click(screen.getByRole('button', { name: /添加模型/ }));
    const card = document.querySelector('.v6-dialog-card');
    expect(card).toBeTruthy();
    await expectNoA11yViolations(card as HTMLElement);
  });

  it('keeps the add-model dialog copy compact', async () => {
    renderModal();
    await screen.findByText('gpt-4o');
    fireEvent.click(screen.getByRole('button', { name: /添加模型/ }));

    expect(screen.queryByText(/仅支持 OpenAI 兼容协议/)).not.toBeInTheDocument();
    expect(screen.queryByText(/经 Fernet 加密存库/)).not.toBeInTheDocument();
    expect(screen.queryByText(/依次验证连通性/)).not.toBeInTheDocument();
    expect(screen.queryByText(/同一把 Key 共用这个名称/)).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: '获取模型列表' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByPlaceholderText('输入模型名'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: '添加', exact: true }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('combobox', { name: '模型名称' }),
    ).toBeInTheDocument();
    expect(screen.getByPlaceholderText('输入 API Key')).toBeInTheDocument();
    expect(screen.getByLabelText('接口地址')).toHaveValue(
      'https://api.deepseek.com/v1',
    );
    const labels = Array.from(
      document.querySelectorAll('.v6-dialog-card .v6-label'),
    ).map((element) => element.textContent?.trim());
    expect(labels.indexOf('接口地址')).toBeLessThan(labels.indexOf('API Key'));
    expect(screen.queryByText(/一把密钥可挂多个模型/)).not.toBeInTheDocument();
    expect(screen.queryByText(/新模型默认类型/)).not.toBeInTheDocument();
    expect(screen.queryByText(/不写入对话记录/)).not.toBeInTheDocument();
    expect(screen.queryByText('密钥名称')).not.toBeInTheDocument();
    expect(
      screen.queryByPlaceholderText('可选，例如：生产环境'),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('启用模型')).not.toBeInTheDocument();
  });

  it('shows an empty interface address for a custom provider', async () => {
    renderModal();
    await screen.findByText('gpt-4o');
    fireEvent.click(screen.getByRole('button', { name: /添加模型/ }));
    fireEvent.click(
      document.querySelector('.v6-dialog-card .v6-sel') as HTMLElement,
    );
    fireEvent.click(screen.getByRole('option', { name: /自定义/ }));
    expect(screen.getByLabelText('接口地址')).toHaveValue('');
    expect(screen.getByLabelText('接口地址')).toHaveAttribute(
      'placeholder',
      'https://api.example.com/v1',
    );
  });

  it('does not expose key management controls', async () => {
    renderModal();
    await screen.findByText('gpt-4o');
    expect(screen.queryByRole('button', { name: /重命名/ })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /删除密钥/ }),
    ).not.toBeInTheDocument();
  });

  it('lets the user name the key while creating a model', async () => {
    renderModal();
    await screen.findByText('gpt-4o');
    fireEvent.click(screen.getByRole('button', { name: /添加模型/ }));

    fireEvent.change(screen.getByLabelText('密钥名称'), {
      target: { value: 'DeepSeek-生产' },
    });
    fireEvent.change(screen.getByLabelText('API Key'), {
      target: { value: 'sk-test-456' },
    });
    fireEvent.click(screen.getByRole('button', { name: '获取模型列表' }));
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: '获取模型列表' }),
      ).toBeEnabled();
    });
    fireEvent.mouseDown(screen.getByRole('combobox', { name: '模型名称' }));
    fireEvent.click(
      await screen.findByText('deepseek-reasoner', {
        selector: '.ant-select-item-option-content',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(apiMocks.createKey).toHaveBeenCalled();
    });
    expect(apiMocks.createKey.mock.calls[0][0]).toMatchObject({
      provider: 'deepseek',
      label: 'DeepSeek-生产',
      api_key: 'sk-test-456',
    });
  });

  it('creates a model without sending a key label', async () => {    renderModal();
    await screen.findByText('gpt-4o');
    fireEvent.click(screen.getByRole('button', { name: /添加模型/ }));

    fireEvent.change(screen.getByLabelText('API Key'), {
      target: { value: 'sk-test-123' },
    });
    fireEvent.click(screen.getByRole('button', { name: '获取模型列表' }));
    await waitFor(() => {
      expect(apiMocks.fetchModelsFromProvider).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: '获取模型列表' }),
      ).toBeEnabled();
    });
    fireEvent.mouseDown(screen.getByRole('combobox', { name: '模型名称' }));
    const option = await screen.findByText('deepseek-reasoner', {
      selector: '.ant-select-item-option-content',
    });
    fireEvent.click(option);
    await waitFor(() => {
      expect(
        document.querySelector('.mc7-model-select')?.textContent,
      ).toContain('deepseek-reasoner');
    });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(apiMocks.createKey).toHaveBeenCalled();
    });
    const payload = apiMocks.createKey.mock.calls[0][0];
    expect(payload).toMatchObject({
      provider: 'deepseek',
      api_key: 'sk-test-123',
      base_url: 'https://api.deepseek.com/v1',
      models: ['deepseek-reasoner'],
      model_types: { 'deepseek-reasoner': 'llm' },
      advanced_config: {
        'deepseek-reasoner': {
          caps: [],
          context: { input: '128K', output: '16K' },
          params: {
            rpm: '600',
            tpm: '200000',
            timeout: '60',
            retry: '2',
            temperature: '0.7',
            max_tokens: '2048',
          },
          enabled: true,
        },
      },
    });
    expect(payload).not.toHaveProperty('label');
  });

  it('rejects a duplicate model before creating a key', async () => {
    renderModal();
    await screen.findByText('gpt-4o');
    fireEvent.click(screen.getByRole('button', { name: /添加模型/ }));
    fireEvent.change(screen.getByLabelText('API Key'), {
      target: { value: 'sk-test-123' },
    });
    fireEvent.click(screen.getByRole('button', { name: '获取模型列表' }));
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: '获取模型列表' }),
      ).toBeEnabled();
    });
    fireEvent.mouseDown(screen.getByRole('combobox', { name: '模型名称' }));
    fireEvent.click(
      await screen.findByText('deepseek-chat', {
        selector: '.ant-select-item-option-content',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    expect(
      await screen.findByText(/该供应商下模型「deepseek-chat」已存在/),
    ).toBeInTheDocument();
    expect(apiMocks.createKey).not.toHaveBeenCalled();
  });

  it('keeps a two-point quadrilateral when yesterday and today both have usage', async () => {
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    const iso = (date: Date) =>
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const yesterdayISO = iso(yesterday);
    const todayISO = iso(today);
    apiMocks.getKeyUsageDaily.mockImplementation(
      async ({ from, to }: { from: string; to: string }) => {
        if (from === yesterdayISO && to === todayISO) {
          return {
            from,
            to,
            total_requests: 6,
            total_tokens: 60,
            days: [
              { date: yesterdayISO, requests: 4, tokens: 40 },
              { date: todayISO, requests: 2, tokens: 20 },
            ],
          };
        }
        return {
          from: todayISO,
          to: todayISO,
          total_requests: 2,
          total_tokens: 20,
          days: [{ date: todayISO, requests: 2, tokens: 20 }],
        };
      },
    );

    renderModal();
    await screen.findByText('gpt-4o');
    fireEvent.click(screen.getByRole('tab', { name: /用量/ }));
    await waitFor(() => expect(apiMocks.getKeyUsageDaily).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: /时间维度/ }));
    fireEvent.click(screen.getByRole('button', { name: '昨天' }));

    await waitFor(() => {
      expect(apiMocks.getKeyUsageDaily).toHaveBeenCalledWith(
        expect.objectContaining({ from: yesterdayISO, to: todayISO }),
      );
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const path = await waitFor(() => {
      const node = document.querySelector('.v7-ua-plot path');
      expect(node).toBeTruthy();
      return node as SVGPathElement;
    });
    const match = path.getAttribute('d')?.match(/^M0 ([\d.]+) L600 ([\d.]+)/);
    expect(match).toBeTruthy();
    expect(Number(match?.[2])).toBeLessThan(160);
    expect(document.querySelector('.v7-ua-chead-v')).toHaveTextContent('4');
  });

  it('applies a custom range from the calendar', async () => {
    renderModal();
    await screen.findByText('gpt-4o');
    fireEvent.click(screen.getByRole('tab', { name: /用量/ }));
    await waitFor(() => expect(apiMocks.getKeyUsageDaily).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: /时间维度/ }));
    expect(
      screen.getByRole('dialog', { name: '选择时间范围' }),
    ).toBeInTheDocument();

    const today = localToday();
    const [year, month, day] = today.split('-').map(Number);
    const dateLabel = `${year}年${month}月${day}日`;
    fireEvent.click(screen.getByRole('button', { name: dateLabel }));
    fireEvent.click(screen.getByRole('button', { name: dateLabel }));
    fireEvent.click(screen.getByRole('button', { name: '应用' }));

    await waitFor(() => {
      expect(apiMocks.getKeyUsageDaily).toHaveBeenCalledWith(
        expect.objectContaining({ from: today, to: today }),
      );
    });
  });

  it('tests an unsaved key for connectivity without loading models', async () => {
    renderModal();
    await screen.findByText('gpt-4o');
    fireEvent.click(screen.getByRole('button', { name: /添加模型/ }));
    fireEvent.change(screen.getByLabelText('API Key'), {
      target: { value: 'sk-test-123' },
    });
    fireEvent.click(screen.getByRole('button', { name: '测试连接' }));

    await waitFor(() => {
      expect(apiMocks.fetchModelsFromProvider).toHaveBeenCalledWith({
        provider: 'deepseek',
        api_key: 'sk-test-123',
        base_url: 'https://api.deepseek.com/v1',
      });
    });
    expect(await screen.findByText('连接成功')).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: '模型名称' }));
    expect(
      screen.queryByText('deepseek-chat', {
        selector: '.ant-select-item-option-content',
      }),
    ).not.toBeInTheDocument();
  });

  it('loads the provider model list from the fetch button', async () => {
    renderModal();
    await screen.findByText('gpt-4o');
    fireEvent.click(screen.getByRole('button', { name: /添加模型/ }));
    fireEvent.change(screen.getByLabelText('API Key'), {
      target: { value: 'sk-test-123' },
    });
    fireEvent.click(screen.getByRole('button', { name: '获取模型列表' }));

    await waitFor(() => {
      expect(apiMocks.fetchModelsFromProvider).toHaveBeenCalledWith({
        provider: 'deepseek',
        api_key: 'sk-test-123',
        base_url: 'https://api.deepseek.com/v1',
      });
    });
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: '获取模型列表' }),
      ).toBeEnabled();
    });
    fireEvent.mouseDown(screen.getByRole('combobox', { name: '模型名称' }));
    const option = await screen.findByText('deepseek-reasoner', {
      selector: '.ant-select-item-option-content',
    });
    fireEvent.click(option);
    await waitFor(() => {
      expect(
        document.querySelector('.mc7-model-select')?.textContent,
      ).toContain('deepseek-reasoner');
    });
  });

  it('fetches models for a saved key from the fetch button', async () => {
    renderModal();
    await screen.findByText('gpt-4o');
    fireEvent.click(screen.getByRole('button', { name: '编辑 gpt-4o' }));
    expect(
      await screen.findByRole('heading', { name: '编辑模型' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '获取模型列表' }));

    await waitFor(() => {
      expect(apiMocks.fetchModelsFromKey).toHaveBeenCalledWith('k-openai');
    });
    fireEvent.mouseDown(screen.getByRole('combobox', { name: '模型名称' }));
    expect(
      await screen.findByText('o3', {
        selector: '.ant-select-item-option-content',
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('gpt-4o-mini', {
        selector: '.ant-select-item-option-content',
      }),
    ).not.toBeInTheDocument();
  });

  it('replaces the edited model with an unused model but keeps siblings', async () => {
    renderModal();
    await screen.findByText('gpt-4o');
    fireEvent.click(screen.getByRole('button', { name: '编辑 gpt-4o' }));
    await screen.findByRole('heading', { name: '编辑模型' });
    fireEvent.click(screen.getByRole('button', { name: '获取模型列表' }));
    await waitFor(() => {
      expect(apiMocks.fetchModelsFromKey).toHaveBeenCalledWith('k-openai');
    });
    fireEvent.mouseDown(screen.getByRole('combobox', { name: '模型名称' }));
    fireEvent.click(
      await screen.findByText('o3', {
        selector: '.ant-select-item-option-content',
      }),
    );
    const card = document.querySelector('.v6-dialog-card') as HTMLElement;
    expect(within(card).getByText('o3')).toBeInTheDocument();
    expect(within(card).queryByText('gpt-4o')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => {
      expect(apiMocks.updateKey).toHaveBeenCalled();
    });
    expect(apiMocks.updateKey.mock.calls[0][1]).toMatchObject({
      models: ['o3', 'gpt-4o-mini'],
      model_types: { o3: 'llm', 'gpt-4o-mini': 'llm' },
    });
  });

  it('omits the tail when the stored key cannot be decrypted', async () => {
    apiMocks.listKeys.mockResolvedValue([
      {
        ...KEY_OPENAI,
        key_masked: '**** (解密失败，请重新录入)',
        models: ['gpt-4o'],
      },
      KEY_DEEPSEEK,
    ]);
    renderModal();
    await screen.findByText('gpt-4o');
    fireEvent.click(screen.getByRole('button', { name: '编辑 gpt-4o' }));
    await screen.findByRole('heading', { name: '编辑模型' });
    const card = document.querySelector('.v6-dialog-card') as HTMLElement;
    expect(within(card).getByText('OpenAI 主')).toBeInTheDocument();
    expect(within(card).queryByText(/····/)).not.toBeInTheDocument();
  });

  it('switches an edit dialog into create mode when the provider changes', async () => {
    renderModal();
    await screen.findByText('gpt-4o');
    fireEvent.click(screen.getByRole('button', { name: '编辑 gpt-4o' }));
    await screen.findByRole('heading', { name: '编辑模型' });

    const providerButton = document.querySelector(
      '.v6-dialog-card .v6-sel',
    ) as HTMLButtonElement;
    expect(providerButton).not.toBeDisabled();
    fireEvent.click(providerButton);
    fireEvent.click(screen.getByRole('option', { name: /DeepSeek/ }));

    expect(
      await screen.findByRole('heading', { name: '添加模型' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('接口地址')).toHaveValue(
      'https://api.deepseek.com/v1',
    );
    expect(screen.getByLabelText('API Key')).toHaveValue('');
    const card = document.querySelector('.v6-dialog-card') as HTMLElement;
    expect(card.querySelectorAll('.ant-select-selection-item')).toHaveLength(0);
    expect(within(card).queryByText('已保存')).not.toBeInTheDocument();
  });

  it('restores and saves advanced config from the key', async () => {
    const keyWithAdvanced: KeyItem = {
      ...KEY_OPENAI,
      advanced_config: {
        'gpt-4o': {
          caps: ['tools', 'vision'],
          context: { input: '64K', output: '32K' },
          params: {
            rpm: '120',
            tpm: '200000',
            timeout: '45',
            retry: '3',
            temperature: '0.7',
            max_tokens: '2048',
          },
          enabled: false,
        },
      },
    };
    apiMocks.listKeys.mockResolvedValue([keyWithAdvanced, KEY_DEEPSEEK]);
    renderModal();
    await screen.findByText('gpt-4o');
    fireEvent.click(screen.getByRole('button', { name: '编辑 gpt-4o' }));
    await screen.findByRole('heading', { name: '编辑模型' });

    expect(screen.getByRole('checkbox', { name: '工具调用' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: '工具调用' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: '图片输入' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: '图片输入' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: '思考模式' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: '思考模式' })).toBeDisabled();

    const inputChips = screen.getByRole('group', { name: '输入上下文' });
    fireEvent.click(within(inputChips).getByRole('button', { name: '1M' }));
    const outputChips = screen.getByRole('group', { name: '输出上下文' });
    fireEvent.click(within(outputChips).getByRole('button', { name: '128K' }));
    fireEvent.click(screen.getByRole('button', { name: /调用参数/ }));
    expect(screen.getByLabelText('RPM 上限')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(apiMocks.updateKey).toHaveBeenCalledWith(
        'k-openai',
        expect.objectContaining({
          advanced_config: {
            'gpt-4o': {
              caps: ['tools', 'vision'],
              context: { input: '1M', output: '128K' },
              params: {
                rpm: '120',
                tpm: '200000',
                timeout: '45',
                retry: '3',
                temperature: '0.7',
                max_tokens: '2048',
              },
              enabled: false,
            },
            'gpt-4o-mini': {
              caps: ['tools', 'vision'],
              context: { input: '1M', output: '128K' },
              params: {
                rpm: '120',
                tpm: '200000',
                timeout: '45',
                retry: '3',
                temperature: '0.7',
                max_tokens: '2048',
              },
              enabled: true,
            },
          },
        }),
      );
    });
  });

  it('shows tts preview controls for a tts model', async () => {
    const ttsKey: KeyItem = {
      ...KEY_OPENAI,
      id: 'k-tts',
      models: ['tts-1'],
      model_types: { 'tts-1': 'tts' },
      advanced_config: {
        'tts-1': {
          caps: [],
          context: { input: '128K', output: '16K' },
          params: { voice: 'alloy', speed: '1.0' },
          enabled: true,
        },
      },
    };
    apiMocks.listKeys.mockResolvedValue([ttsKey]);
    renderModal();
    await screen.findByText('tts-1');
    fireEvent.click(screen.getByRole('button', { name: '编辑 tts-1' }));
    await screen.findByRole('heading', { name: '编辑模型' });

    expect(screen.getByText('语音合成试听')).toBeInTheDocument();
    expect(screen.getByLabelText('试听文本')).toHaveValue(
      '你好，这是语音合成测试。',
    );
    expect(screen.getByRole('button', { name: '试听' })).toBeEnabled();
  });

  it('shows asr transcription controls for a speech2text model', async () => {
    const asrKey: KeyItem = {
      ...KEY_OPENAI,
      id: 'k-asr',
      models: ['whisper-1'],
      model_types: { 'whisper-1': 'speech2text' },
      advanced_config: {
        'whisper-1': {
          caps: [],
          context: { input: '128K', output: '16K' },
          params: { language: 'zh' },
          enabled: true,
        },
      },
    };
    apiMocks.listKeys.mockResolvedValue([asrKey]);
    renderModal();
    await screen.findByText('whisper-1');
    fireEvent.click(screen.getByRole('button', { name: '编辑 whisper-1' }));
    await screen.findByRole('heading', { name: '编辑模型' });

    expect(screen.getByText('语音识别测试')).toBeInTheDocument();
    expect(screen.getByLabelText('语音识别音频')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '转写' })).toBeDisabled();
  });

  it('maps backend embedding type to embed params', async () => {
    const embedKey: KeyItem = {
      ...KEY_DEEPSEEK,
      models: ['BAAI/bge-m3'],
      model_types: { 'BAAI/bge-m3': 'embedding' },
      advanced_config: {
        'BAAI/bge-m3': {
          caps: ['tools'],
          context: { input: '64K', output: '8K' },
          params: {
            rpm: '600',
            tpm: '200000',
            timeout: '60',
            retry: '2',
            batch_size: '64',
          },
        },
      },
    };
    apiMocks.listKeys.mockResolvedValue([embedKey]);
    renderModal();
    await screen.findByText('BAAI/bge-m3');
    fireEvent.click(screen.getByRole('button', { name: '编辑 BAAI/bge-m3' }));
    await screen.findByRole('heading', { name: '编辑模型' });
    expect(screen.getByRole('button', { name: '嵌入模型' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    fireEvent.click(screen.getByRole('button', { name: /调用参数/ }));
    expect(screen.getByLabelText('批量大小')).toHaveValue('64');
    expect(screen.getByLabelText('批量大小')).toBeDisabled();
    expect(screen.queryByLabelText('温度')).not.toBeInTheDocument();
  });

  it('removes one model from its key after dialog confirmation', async () => {
    renderModal();
    await screen.findByText('gpt-4o');
    fireEvent.click(screen.getByRole('button', { name: '删除 gpt-4o' }));
    expect(screen.getByText('删除模型')).toBeInTheDocument();
    expect(screen.getByText(/确定要删除「gpt-4o」/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '删除', exact: true }));

    await waitFor(() => {
      expect(apiMocks.updateKey).toHaveBeenCalledWith('k-openai', {
        models: ['gpt-4o-mini'],
        model_types: { 'gpt-4o-mini': 'llm' },
      });
    });
  });

  it('keeps the model when the delete dialog is canceled', async () => {
    renderModal();
    await screen.findByText('gpt-4o');
    fireEvent.click(screen.getByRole('button', { name: '删除 gpt-4o' }));
    fireEvent.click(screen.getByRole('button', { name: '取消', exact: true }));

    await waitFor(() => {
      expect(screen.queryByText('删除模型')).not.toBeInTheDocument();
    });
    expect(apiMocks.updateKey).not.toHaveBeenCalled();
    expect(apiMocks.deleteKey).not.toHaveBeenCalled();
  });

  it('deletes the internal key when the last model is removed', async () => {
    renderModal();
    await screen.findByText('deepseek-chat');
    fireEvent.click(screen.getByRole('button', { name: '删除 deepseek-chat' }));
    expect(screen.getByText('删除模型')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '删除', exact: true }));

    await waitFor(() => {
      expect(apiMocks.deleteKey).toHaveBeenCalledWith('k-deepseek');
    });
    expect(apiMocks.updateKey).not.toHaveBeenCalled();
  });

  it('shows only the current model and a compact saved-key hint when editing', async () => {
    renderModal();
    await screen.findByText('gpt-4o');
    fireEvent.click(screen.getByRole('button', { name: '编辑 gpt-4o' }));
    await screen.findByRole('heading', { name: '编辑模型' });
    const card = document.querySelector('.v6-dialog-card') as HTMLElement;
    expect(within(card).getByText('gpt-4o')).toBeInTheDocument();
    expect(within(card).queryByText('gpt-4o-mini')).not.toBeInTheDocument();
    expect(
      within(card).getByText('OpenAI 主 ····1234'),
    ).toBeInTheDocument();
    expect(
      within(card).getByPlaceholderText('输入 API Key'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(apiMocks.updateKey).toHaveBeenCalledWith(
        'k-openai',
        expect.objectContaining({
          models: ['gpt-4o', 'gpt-4o-mini'],
        }),
      );
      expect(apiMocks.updateKey.mock.calls[0][1]).not.toHaveProperty('label');
    });
  });

  it('renames a key from the vault drawer and refreshes the usage filter', async () => {
    apiMocks.updateKey.mockImplementation(async (_id: string, cfg: { label?: string }) => ({
      ...KEY_OPENAI,
      label: cfg.label || KEY_OPENAI.label,
    }));
    renderModal();
    await screen.findByText('gpt-4o');

    // 重命名入口只存在于凭据抽屉，编辑模型弹窗里不再提供。
    fireEvent.click(screen.getByRole('button', { name: '凭据管理' }));
    fireEvent.click(
      await screen.findByRole('button', { name: '重命名密钥 OpenAI 主' }),
    );
    const input = screen.getByLabelText('新密钥名称') as HTMLInputElement;
    expect(input).toHaveValue('OpenAI 主');

    apiMocks.listKeys.mockResolvedValue([
      { ...KEY_OPENAI, label: '主力 OpenAI' },
      KEY_DEEPSEEK,
    ]);
    fireEvent.change(input, { target: { value: '主力 OpenAI' } });
    fireEvent.click(screen.getByRole('button', { name: '确认改名' }));

    await waitFor(() => {
      expect(apiMocks.updateKey).toHaveBeenCalledWith('k-openai', {
        label: '主力 OpenAI',
      });
    });
    expect((await screen.findAllByText('主力 OpenAI')).length).toBeGreaterThan(0);
    expect(apiMocks.listKeys).toHaveBeenCalledTimes(2);
  });

  it('warns about a duplicate key name without blocking the rename', async () => {
    apiMocks.listKeys.mockResolvedValue([
      KEY_OPENAI,
      { ...KEY_OPENAI, id: 'k-openai-2', label: 'OpenAI 备用', models: ['o3'] },
      KEY_DEEPSEEK,
    ]);
    renderModal();
    await screen.findByText('gpt-4o');

    fireEvent.click(screen.getByRole('button', { name: '凭据管理' }));
    fireEvent.click(
      await screen.findByRole('button', { name: '重命名密钥 OpenAI 主' }),
    );
    fireEvent.change(screen.getByLabelText('新密钥名称'), {
      target: { value: 'OpenAI 备用' },
    });
    expect(
      await screen.findByText(/同供应商下已有同名密钥/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '确认改名' })).toBeEnabled();
  });

  it('toggles key active state from the vault drawer', async () => {
    renderModal();
    await screen.findByText('gpt-4o');

    fireEvent.click(screen.getByRole('button', { name: '凭据管理' }));
    fireEvent.click(
      await screen.findByRole('button', { name: '禁用密钥 OpenAI 主' }),
    );

    await waitFor(() => {
      expect(apiMocks.updateKey).toHaveBeenCalledWith('k-openai', {
        is_active: false,
      });
    });
  });

  it('reads real daily usage for the usage tab', async () => {
    renderModal();
    await screen.findByText('gpt-4o');
    fireEvent.click(screen.getByRole('tab', { name: /用量/ }));

    await waitFor(() => {
      expect(apiMocks.getKeyUsageDaily).toHaveBeenCalled();
    });
    expect(await screen.findByText('10')).toBeInTheDocument();
  });

  it('tests only the clicked model from the model row', async () => {
    apiMocks.testKeyConnection.mockReturnValue(new Promise(() => {}));
    renderModal();
    await screen.findByText('gpt-4o');
    fireEvent.click(screen.getByRole('button', { name: '测试 gpt-4o' }));
    await waitFor(() => {
      expect(apiMocks.testKeyConnection).toHaveBeenCalledWith('k-openai', 'gpt-4o');
    });
    const testButton = screen.getByRole('button', { name: '测试 gpt-4o' });
    expect(testButton).toBeDisabled();
    expect(testButton.querySelector('svg.lucide-link')).toBeTruthy();
    expect(testButton.querySelector('.animate-spin')).toBeNull();
    expect(screen.getByRole('button', { name: '测试 gpt-4o-mini' })).not.toBeDisabled();
    expect(screen.queryByText('测试中…')).not.toBeInTheDocument();
    expect(screen.getAllByText('语言模型').length).toBeGreaterThan(0);
  });

  it('tests a model from the model row', async () => {
    renderModal();
    await screen.findByText('gpt-4o');
    fireEvent.click(screen.getByRole('button', { name: '测试 gpt-4o' }));
    await waitFor(() => {
      expect(apiMocks.testKeyConnection).toHaveBeenCalledWith('k-openai', 'gpt-4o');
    });
    await screen.findByText('连接成功');
    const toast = document.querySelector('.v6-toast');
    expect(toast).toHaveTextContent('连接成功');
    expect(toast?.querySelector('.v6-toast-icon')).toBeTruthy();
  });

  it('tests the saved key itself without selecting a model', async () => {
    renderModal();
    await screen.findByText('gpt-4o');
    fireEvent.click(screen.getByRole('button', { name: '编辑 gpt-4o' }));
    await screen.findByRole('heading', { name: '编辑模型' });

    fireEvent.click(screen.getByRole('button', { name: '测试密钥' }));

    await waitFor(() => {
      expect(apiMocks.testKeyConnection).toHaveBeenCalledWith('k-openai');
    });
    const result = await waitFor(() => {
      const node = document.querySelector('.v6-keytest');
      expect(node).toBeTruthy();
      return node as HTMLElement;
    });
    expect(result).toHaveTextContent('连接正常');
    expect(result).toHaveClass('is-ok');
  });

  it('names the owning key and remaining models in the delete dialog', async () => {
    renderModal();
    await screen.findByText('gpt-4o');
    fireEvent.click(screen.getByRole('button', { name: '删除 gpt-4o' }));

    expect(screen.getAllByText(/删除后仅从密钥/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/OpenAI 主/).length).toBeGreaterThan(0);
  });

  it('warns that the last model removal also drops the key', async () => {
    renderModal();
    await screen.findByText('deepseek-chat');
    fireEvent.click(screen.getByRole('button', { name: '删除 deepseek-chat' }));

    expect(screen.getAllByText(/最后一个模型/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/kuv4/).length).toBeGreaterThan(0);
  });
});
