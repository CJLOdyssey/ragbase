import {
  createKnowledgeBase,
  deleteKnowledgeBase,
  listKnowledgeBases,
  updateKnowledgeBase,
} from '../../../api/client/knowledgeBases';
import { listKnowledgeItems } from '../../../api/client/knowledgeItems';
import KnowledgeBasePage from '../KnowledgeBasePage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '../../../utils/useToast';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api/client/knowledgeBases', () => ({
  listKnowledgeBases: vi.fn(),
  createKnowledgeBase: vi.fn(),
  updateKnowledgeBase: vi.fn(),
  deleteKnowledgeBase: vi.fn(),
  assignKnowledgeItemToKb: vi.fn(),
}));

vi.mock('../../../api/client/knowledgeItems', () => ({
  listKnowledgeItems: vi.fn(),
}));

vi.mock('../../../api/client/models', () => ({
  listModels: vi.fn().mockResolvedValue([
    {
      id: 'bge-m3',
      label: 'bge-m3',
      provider: 'siliconflow',
      type: 'embedding',
    },
    { id: 'gpt-4o', label: 'gpt-4o', provider: 'openai', type: 'llm' },
  ]),
}));

vi.mock('../../../api/client/ragTest', () => ({
  testRetrieval: vi.fn(),
}));

vi.mock('../../../components/auth/AuthContext', () => ({
  useAuth: () => ({ user: { username: 'admin' } }),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: {
      changeLanguage: vi.fn(),
      language: 'zh-CN',
    },
  }),
}));

describe('KnowledgeBasePage', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
        },
      },
    });
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const renderWithClient = (ui: React.ReactElement) => {
    return render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>{ui}</MemoryRouter>
      </QueryClientProvider>,
    );
  };

  it('renders knowledge base page title', async () => {
    vi.mocked(listKnowledgeBases).mockResolvedValue([]);
    vi.mocked(listKnowledgeItems).mockResolvedValue([]);

    renderWithClient(<KnowledgeBasePage />);

    await waitFor(() => {
      expect(screen.getByText('kb.title')).toBeInTheDocument();
    });
  });

  it('displays create button', async () => {
    vi.mocked(listKnowledgeBases).mockResolvedValue([]);
    vi.mocked(listKnowledgeItems).mockResolvedValue([]);

    renderWithClient(<KnowledgeBasePage />);

    await waitFor(() => {
      expect(screen.getByText('kb.create')).toBeInTheDocument();
    });
  });

  it('shows empty state when no knowledge bases', async () => {
    vi.mocked(listKnowledgeBases).mockResolvedValue([]);
    vi.mocked(listKnowledgeItems).mockResolvedValue([]);

    renderWithClient(<KnowledgeBasePage />);

    await waitFor(() => {
      expect(screen.getByText('kb.noKbs')).toBeInTheDocument();
    });
  });

  it('renders knowledge base list', async () => {
    const mockKbs = [
      {
        id: 'kb-1',
        name: '测试知识库',
        description: '这是一个测试知识库',
        knowledgeItemCount: 5,
        createdAt: '2024-01-01T00:00:00Z',
        updated_at: '2024-01-01T00:00:00Z',
      },
    ];

    vi.mocked(listKnowledgeBases).mockResolvedValue(mockKbs);
    vi.mocked(listKnowledgeItems).mockResolvedValue([]);

    renderWithClient(<KnowledgeBasePage />);

    await waitFor(() => {
      expect(screen.getByText('测试知识库')).toBeInTheDocument();
      expect(screen.getByText('这是一个测试知识库')).toBeInTheDocument();
    });

    // 创建者筛选和卡片类型标签已移除
    expect(screen.queryByText('kb.list.creator')).not.toBeInTheDocument();
    expect(screen.queryByText('kb.list.general')).not.toBeInTheDocument();
  });

  it('opens create modal when clicking create button', async () => {
    vi.mocked(listKnowledgeBases).mockResolvedValue([]);
    vi.mocked(listKnowledgeItems).mockResolvedValue([]);

    renderWithClient(<KnowledgeBasePage />);

    await waitFor(() => {
      const createButton = screen.getByText('kb.create');
      fireEvent.click(createButton);
    });

    await waitFor(() => {
      expect(screen.getByText('kb.createGeneralTitle')).toBeInTheDocument();
    });
  });

  it('creates new knowledge base', async () => {
    const user = userEvent.setup();
    vi.mocked(listKnowledgeBases).mockResolvedValue([]);
    vi.mocked(listKnowledgeItems).mockResolvedValue([]);
    vi.mocked(createKnowledgeBase).mockResolvedValue({
      id: 'new-kb',
      name: '新知识库',
      description: '描述',
      embedModel: 'bge-m3',
      createdAt: '2024-01-01T00:00:00Z',
      updated_at: '2024-01-01T00:00:00Z',
    });

    renderWithClient(<KnowledgeBasePage />);

    await waitFor(() => {
      const createButton = screen.getByText('kb.create');
      fireEvent.click(createButton);
    });

    await waitFor(() => {
      expect(screen.getByText('kb.createGeneralTitle')).toBeInTheDocument();
    });

    // 通过 test id 找到弹窗内输入框，避免命中页面顶部的搜索框
    const nameInput = screen.getByTestId('kb-name-input');

    await user.type(nameInput, '新知识库');

    // 等待模型列表加载并自动预填第一个 embedding 模型
    await waitFor(() => expect(screen.getByText('bge-m3')).toBeInTheDocument());

    // 头像不是固定图标：打开选择器并选一个 emoji，随后应写入 parserConfig
    fireEvent.click(
      screen.getByRole('button', { name: /avatarTip|点击设置头像/ }),
    );
    fireEvent.click(await screen.findByRole('button', { name: /📚/ }));

    await user.click(
      screen.getByRole('button', { name: 'kb.createModal.create' }),
    );

    // 新弹窗没有描述字段；创建时 description 为空，模型写入 parserConfig
    await waitFor(() => {
      expect(createKnowledgeBase).toHaveBeenCalledWith(
        '新知识库',
        '',
        'bge-m3',
        {
          chunkSize: 512,
          overlap: 64,
          contextualRetrieval: false,
          avatar: '📚',
        },
      );
    });
  });

  it('edits a knowledge base via edit modal', async () => {
    const user = userEvent.setup();
    vi.mocked(listKnowledgeBases).mockResolvedValue([
      {
        id: 'kb-1',
        name: '测试知识库',
        description: '',
        embedModel: 'bge-m3',
        knowledgeItemCount: 0,
        createdAt: '2024-01-01T00:00:00Z',
        updatedAt: '2024-01-01T00:00:00Z',
      },
    ]);
    vi.mocked(listKnowledgeItems).mockResolvedValue([]);
    vi.mocked(updateKnowledgeBase).mockResolvedValue({
      id: 'kb-1',
      name: '改名库',
      description: '',
      embedModel: 'bge-m3',
      createdAt: '2024-01-01T00:00:00Z',
      updatedAt: '2024-01-01T00:00:00Z',
    });

    renderWithClient(<KnowledgeBasePage />);

    await waitFor(() => {
      expect(screen.getByText('测试知识库')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'kb.list.more' }));
    fireEvent.click(await screen.findByText('kb.list.editInfo'));

    await waitFor(() => {
      expect(screen.getByText('kb.editInfoTitle')).toBeInTheDocument();
    });

    const nameInput = screen.getByTestId('kb-info-name-input');
    // 等待表单预填 effect 完成后再改值，避免被覆盖
    await waitFor(() => expect(nameInput).toHaveValue('测试知识库'));
    await user.clear(nameInput);
    await user.type(nameInput, '改名库');

    await user.click(screen.getByRole('button', { name: 'confirm.confirm' }));

    await waitFor(() => {
      expect(updateKnowledgeBase).toHaveBeenCalledWith(
        'kb-1',
        '改名库',
        '',
        undefined,
        undefined,
      );
    });
  });

  it('shows the three remaining card actions', async () => {
    vi.mocked(listKnowledgeBases).mockResolvedValue([
      {
        id: 'kb-1',
        name: '测试库',
        description: '',
        embedModel: 'bge-m3',
        knowledgeItemCount: 0,
        createdAt: '2024-01-01T00:00:00Z',
        updatedAt: '2024-01-01T00:00:00Z',
      },
    ]);
    vi.mocked(listKnowledgeItems).mockResolvedValue([]);

    renderWithClient(<KnowledgeBasePage />);

    await waitFor(() => {
      expect(screen.getByText('测试库')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'kb.list.more' }));

    expect(await screen.findByText('kb.list.editInfo')).toBeInTheDocument();
    expect(screen.getByText('kb.list.export')).toBeInTheDocument();
    expect(screen.getByText('confirm.delete')).toBeInTheDocument();
    expect(screen.queryByText('kb.list.moveTo')).not.toBeInTheDocument();
    expect(
      screen.queryByText('kb.list.permissionSettings'),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('ragTest.button')).not.toBeInTheDocument();
  });

  it('downloads a knowledge base manifest from the card menu', async () => {
    const createObjectURL = vi.fn(() => 'blob:kb-export');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectURL,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectURL,
    });
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    vi.mocked(listKnowledgeBases).mockResolvedValue([
      {
        id: 'kb-1',
        name: '导出库',
        description: '',
        embedModel: 'bge-m3',
        knowledgeItemCount: 1,
        createdAt: '2024-01-01T00:00:00Z',
        updatedAt: '2024-01-01T00:00:00Z',
      },
    ]);
    vi.mocked(listKnowledgeItems).mockResolvedValue([
      {
        id: 'item-1',
        name: '文档.txt',
        fileType: 'txt',
        size: 12,
        status: 'indexed',
        knowledgeBaseId: 'kb-1',
        createdAt: '2024-01-01T00:00:00Z',
        updatedAt: '2024-01-01T00:00:00Z',
      },
    ] as never);

    renderWithClient(<KnowledgeBasePage />);

    await waitFor(() => {
      expect(screen.getByText('导出库')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'kb.list.more' }));
    fireEvent.click(await screen.findByText('kb.list.export'));

    await waitFor(() => {
      expect(listKnowledgeItems).toHaveBeenCalledWith({
        knowledge_base_id: 'kb-1',
        sort_by: 'created_at',
        order: 'asc',
      });
      expect(createObjectURL).toHaveBeenCalledTimes(1);
    });
    // listKnowledgeItems 自身会翻页，导出层不得再次按 page 循环导致重复数据。
    expect(
      vi.mocked(listKnowledgeItems).mock.calls.filter(
        ([params]) => params?.knowledge_base_id === 'kb-1' && params?.page !== undefined,
      ),
    ).toHaveLength(0);
    expect(clickSpy).toHaveBeenCalled();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:kb-export');
  });

  it('deletes a knowledge base after confirmation', async () => {
    vi.mocked(listKnowledgeBases).mockResolvedValue([
      {
        id: 'kb-1',
        name: '待删除库',
        description: '',
        embedModel: 'bge-m3',
        knowledgeItemCount: 0,
        createdAt: '2024-01-01T00:00:00Z',
        updatedAt: '2024-01-01T00:00:00Z',
      },
    ]);
    vi.mocked(listKnowledgeItems).mockResolvedValue([]);

    renderWithClient(<KnowledgeBasePage />);

    await waitFor(() => {
      expect(screen.getByText('待删除库')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'kb.list.more' }));
    fireEvent.click(await screen.findByText('confirm.delete'));

    const confirmButton = await screen.findByRole('button', {
      name: 'confirm.confirm',
    });
    fireEvent.click(confirmButton);

    await waitFor(() => {
      expect(deleteKnowledgeBase).toHaveBeenCalledWith('kb-1');
    });
  });

  it('batch selects cards and deletes them after confirmation', async () => {
    vi.mocked(listKnowledgeBases).mockResolvedValue([
      {
        id: 'kb-1',
        name: '批量库A',
        description: '',
        embedModel: 'bge-m3',
        knowledgeItemCount: 0,
        createdAt: '2024-01-01T00:00:00Z',
        updatedAt: '2024-01-01T00:00:00Z',
      },
      {
        id: 'kb-2',
        name: '批量库B',
        description: '',
        embedModel: 'bge-m3',
        knowledgeItemCount: 0,
        createdAt: '2024-01-01T00:00:00Z',
        updatedAt: '2024-01-01T00:00:00Z',
      },
    ]);
    vi.mocked(listKnowledgeItems).mockResolvedValue([]);

    renderWithClient(<KnowledgeBasePage />);

    await waitFor(() => {
      expect(screen.getByText('批量库A')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'kb.list.batch' }));
    fireEvent.click(screen.getByText('批量库A').closest('article')!);
    fireEvent.click(
      screen.getByRole('button', { name: 'kb.list.batchDelete' }),
    );

    const confirmButton = await screen.findByRole('button', {
      name: 'confirm.confirm',
    });
    fireEvent.click(confirmButton);

    await waitFor(() => {
      expect(deleteKnowledgeBase).toHaveBeenCalledWith('kb-1');
      expect(deleteKnowledgeBase).not.toHaveBeenCalledWith('kb-2');
    });
  });

  it('batch delete keeps failed cards selected and refreshes after partial failure', async () => {
    vi.mocked(listKnowledgeBases).mockResolvedValue([
      {
        id: 'kb-1',
        name: '可删库',
        description: '',
        embedModel: 'bge-m3',
        knowledgeItemCount: 0,
        createdAt: '2024-01-01T00:00:00Z',
        updatedAt: '2024-01-01T00:00:00Z',
      },
      {
        id: 'kb-2',
        name: '失败库',
        description: '',
        embedModel: 'bge-m3',
        knowledgeItemCount: 0,
        createdAt: '2024-01-01T00:00:00Z',
        updatedAt: '2024-01-01T00:00:00Z',
      },
    ]);
    vi.mocked(listKnowledgeItems).mockResolvedValue([]);
    vi.mocked(deleteKnowledgeBase)
      .mockResolvedValueOnce({ deleted: true } as never)
      .mockRejectedValueOnce(new Error('boom'));

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <ToastProvider>
            <KnowledgeBasePage />
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText('可删库');
    fireEvent.click(screen.getByRole('button', { name: 'kb.list.batch' }));
    fireEvent.click(screen.getByText('可删库').closest('article')!);
    fireEvent.click(screen.getByText('失败库').closest('article')!);
    fireEvent.click(screen.getByRole('button', { name: 'kb.list.batchDelete' }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'confirm.confirm' }),
    );

    await waitFor(() => {
      expect(deleteKnowledgeBase).toHaveBeenCalledWith('kb-1');
      expect(deleteKnowledgeBase).toHaveBeenCalledWith('kb-2');
      expect(screen.getByText('kb.list.batchDeletePartial')).toBeInTheDocument();
      // 列表与条目缓存都必须刷新，即使有一个删除失败。
      expect(listKnowledgeItems.mock.calls.length).toBeGreaterThanOrEqual(2);
    });
    // 失败项保留选中，批量模式保持开启，便于直接重试。
    expect(
      screen.getByRole('button', { name: 'kb.list.batch' }),
    ).toHaveAttribute('aria-pressed', 'true');
  });
});
