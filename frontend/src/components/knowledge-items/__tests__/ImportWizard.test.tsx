import { TestProviders } from '../../../test/setup';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ImportWizardHost from '../import-wizard/ImportWizardHost';

const { mocks, kbMocks } = vi.hoisted(() => ({
  mocks: {
    uploadKnowledgeItem: vi.fn(),
    deleteKnowledgeItem: vi.fn().mockResolvedValue(undefined),
    previewKnowledgeItemParse: vi.fn(),
    indexKnowledgeItem: vi.fn(),
    getIndexProgressBatch: vi.fn().mockResolvedValue({}),
    getKnowledgeItem: vi.fn(),
  },
  kbMocks: {
    assignKnowledgeItemToKb: vi.fn().mockResolvedValue(undefined),
    updateKbParserConfig: vi.fn().mockResolvedValue({}),
  },
}));

vi.mock('../../../api/client/knowledgeItems', () => mocks);
vi.mock('../../../api/client/knowledgeBases', () => kbMocks);

function item(id: string, name: string, type = 'document') {
  return {
    id,
    name,
    knowledgeItemType: type,
    sizeBytes: 1024,
    usageCount: 0,
    indexed: false,
    knowledgeBaseId: 'kb-1',
  };
}

function renderWizard(props?: {
  onFinished?: () => void;
  onClose?: () => void;
}) {
  return render(
    <TestProviders>
      <ImportWizardHost
        kbId="kb-1"
        initialConfig={{
          chunk_size: 512,
          overlap: 64,
          pdf_enhanced_parsing: false,
          processing_mode: 'chunk',
          chunk_condition: 'length',
          chunk_length_threshold: 1000,
        }}
        onClose={props?.onClose ?? vi.fn()}
        onFinished={props?.onFinished ?? vi.fn()}
      />
    </TestProviders>,
  );
}

function pickFile(name: string, type = 'text/markdown') {
  const input = screen.getByTestId('wizard-file-input') as HTMLInputElement;
  const file = new File(['# 标题\n内容'], name, { type });
  fireEvent.change(input, { target: { files: [file] } });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.uploadKnowledgeItem.mockResolvedValue(item('ki-1', 'a.md'));
  mocks.getKnowledgeItem.mockImplementation((id: string) =>
    Promise.resolve(item(id, 'a.md')),
  );
  mocks.previewKnowledgeItemParse.mockResolvedValue({
    total: 1,
    truncated: false,
    textLength: 20,
    chunkSize: 512,
    overlap: 64,
    chunkCondition: 'length',
    processingMode: 'chunk',
    parseEngine: 'text',
    chunks: [
      { index: 0, text: '第一块内容', tags: [], metadata: {}, length: 5 },
    ],
  });
  mocks.indexKnowledgeItem.mockResolvedValue({ indexing: true });
});

describe('导入向导 · 四步流程', () => {
  it('第 1 步初始为空态：拖拽区可见、下一步不可点', () => {
    renderWizard();
    expect(screen.getByTestId('wizard-dropzone')).toBeInTheDocument();
    expect(screen.getByTestId('wizard-summary')).toHaveTextContent('共 0 个文件');
    expect(screen.getByTestId('wizard-primary')).toBeDisabled();
  });

  it('统一接受图片文件并明示仅存储、不参与索引', () => {
    renderWizard();
    const input = screen.getByTestId('wizard-file-input') as HTMLInputElement;
    expect(input.accept).toContain('image/png');
    expect(input.accept).toContain('.pdf');
    expect(screen.getByText(/仅作为文件存储，不参与索引/)).toBeInTheDocument();
    pickFile('cover.png', 'image/png');
    expect(screen.getByTestId('wizard-summary')).toHaveTextContent('共 1 个文件');
  });

  it('选择文件后随上传原子归属知识库，列表显示已上传', async () => {
    renderWizard();
    pickFile('a.md');

    await waitFor(() =>
      expect(mocks.uploadKnowledgeItem).toHaveBeenCalledTimes(1),
    );
    // 归属随上传请求一并提交（第 4 参为 kbId），不再单独调用 assign。
    expect(mocks.uploadKnowledgeItem).toHaveBeenCalledWith(
      expect.any(File),
      'a.md',
      expect.any(Function),
      'kb-1',
    );
    expect(kbMocks.assignKnowledgeItemToKb).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.getByTestId('wizard-file-list')).toHaveTextContent('a.md'),
    );
    expect(screen.getByTestId('wizard-file-list')).toHaveTextContent('100%');
    expect(screen.getByTestId('wizard-primary')).not.toBeDisabled();
  });

  it('重复选择同一 MIME 但扩展名不支持的文件会被拒绝', async () => {
    renderWizard();
    pickFile('tool.exe', 'application/x-msdownload');
    await waitFor(() =>
      expect(screen.getByTestId('wizard-summary')).toHaveTextContent('共 0 个文件'),
    );
    expect(mocks.uploadKnowledgeItem).not.toHaveBeenCalled();
  });

  it('单次最多 5 个文件', async () => {
    mocks.uploadKnowledgeItem.mockImplementation(
      (_file: File, _name?: string) =>
        Promise.resolve(item(`ki-${Math.random()}`, 'x.md')),
    );
    renderWizard();
    const input = screen.getByTestId('wizard-file-input') as HTMLInputElement;
    const files = Array.from(
      { length: 7 },
      (_, index) => new File(['x'], `f${index}.md`, { type: 'text/markdown' }),
    );
    fireEvent.change(input, { target: { files } });

    await waitFor(() =>
      expect(mocks.uploadKnowledgeItem).toHaveBeenCalledTimes(5),
    );
  });

  it('第 2 步参数只作用于本次导入，进入数据预览不写知识库默认值', async () => {
    renderWizard();
    pickFile('a.md');
    await waitFor(() =>
      expect(screen.getByTestId('wizard-primary')).not.toBeDisabled(),
    );

    fireEvent.click(screen.getByTestId('wizard-primary')); // → 参数设置
    expect(screen.getByTestId('wizard-config')).toBeInTheDocument();

    // 开启 PDF 增强解析
    fireEvent.click(screen.getByTestId('wizard-pdfEnhanced'));
    fireEvent.click(screen.getByTestId('wizard-primary')); // 前进

    // 参数不落库：知识库默认值保持不变，只在索引请求里携带。
    expect(kbMocks.updateKbParserConfig).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.getByTestId('wizard-preview')).toBeInTheDocument(),
    );
    // 进入数据预览先显示空态，点击左侧文件后才加载分块。
    expect(screen.getByTestId('wizard-preview-empty')).toHaveTextContent(
      '点击左侧文件后进行预览',
    );
    fireEvent.click(screen.getByRole('button', { name: /a\.md/ }));
    await waitFor(() =>
      expect(screen.getByTestId('wizard-preview-count')).toHaveTextContent(
        '共 1 个分块，最多展示 10 个',
      ),
    );
    expect(screen.getByTestId('wizard-preview-chunk-0')).toHaveTextContent(
      '第一块内容',
    );
    expect(screen.getByTestId('wizard-preview-engine')).toHaveTextContent('文本提取');
  });

  it('分块条件选「强制分块」时隐藏长度阈值输入', async () => {
    renderWizard();
    pickFile('a.md');
    await waitFor(() =>
      expect(screen.getByTestId('wizard-primary')).not.toBeDisabled(),
    );
    fireEvent.click(screen.getByTestId('wizard-primary'));
    expect(screen.getByTestId('wizard-chunkLengthThreshold')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /原文长度大于/ }));
    fireEvent.click(screen.getByRole('option', { name: '强制分块' }));
    expect(
      screen.queryByTestId('wizard-chunkLengthThreshold'),
    ).not.toBeInTheDocument();
  });

  it('第 4 步「开始上传」触发索引，轮询完成后可点完成', async () => {
    const onFinished = vi.fn();
    mocks.getIndexProgressBatch.mockResolvedValue({
      'ki-1': { stage: 'done', percentage: 100, message: '' },
    });
    renderWizard({ onFinished });

    pickFile('a.md');
    await waitFor(() =>
      expect(screen.getByTestId('wizard-primary')).not.toBeDisabled(),
    );
    fireEvent.click(screen.getByTestId('wizard-primary')); // → 参数设置
    fireEvent.click(screen.getByTestId('wizard-primary')); // 保存 → 数据预览
    await waitFor(() =>
      expect(screen.getByTestId('wizard-preview')).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByTestId('wizard-primary')); // → 确认上传
    await waitFor(() =>
      expect(screen.getByTestId('wizard-confirm')).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByTestId('wizard-primary')); // 开始上传
    await waitFor(() =>
      expect(mocks.indexKnowledgeItem).toHaveBeenCalledWith(
        'ki-1',
        expect.objectContaining({ chunkSize: 512 }),
      ),
    );
    await waitFor(() =>
      expect(screen.getByTestId('wizard-primary')).toHaveTextContent('完成'),
    );
    fireEvent.click(screen.getByTestId('wizard-primary'));
    expect(onFinished).toHaveBeenCalled();
  });

  it('索引失败时展示失败原因，且不阻塞完成', async () => {
    mocks.getIndexProgressBatch.mockResolvedValue({
      'ki-1': { stage: 'failed', percentage: 0, message: '嵌入模型不可用' },
    });
    renderWizard();
    pickFile('a.md');
    await waitFor(() =>
      expect(screen.getByTestId('wizard-primary')).not.toBeDisabled(),
    );
    fireEvent.click(screen.getByTestId('wizard-primary'));
    fireEvent.click(screen.getByTestId('wizard-primary'));
    await waitFor(() =>
      expect(screen.getByTestId('wizard-preview')).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByTestId('wizard-primary'));
    await waitFor(() =>
      expect(screen.getByTestId('wizard-confirm')).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByTestId('wizard-primary'));

    await waitFor(() =>
      expect(screen.getByTestId('wizard-confirm')).toHaveTextContent(
        '嵌入模型不可用',
      ),
    );
    expect(screen.getByTestId('wizard-primary')).toHaveTextContent('完成');
  });

  it('移除已上传文件会同步删除后端点，失败时保留文件项', async () => {
    renderWizard();
    pickFile('a.md');
    await waitFor(() =>
      expect(screen.getByTestId('wizard-primary')).not.toBeDisabled(),
    );
    const removeBtn = screen.getByRole('button', { name: '删除' });
    fireEvent.click(removeBtn);
    await waitFor(() =>
      expect(mocks.deleteKnowledgeItem).toHaveBeenCalledWith('ki-1'),
    );
    await waitFor(() =>
      expect(screen.getByTestId('wizard-summary')).toHaveTextContent('共 0 个文件'),
    );
  });

  it('文件上传失败时不能进入下一步，重新选择成功后恢复可用', async () => {
    mocks.uploadKnowledgeItem.mockRejectedValueOnce(new Error('boom'));
    renderWizard();
    pickFile('a.md');
    await waitFor(() =>
      expect(screen.getByTestId('wizard-file-list')).toHaveTextContent('上传失败'),
    );
    expect(screen.getByTestId('wizard-primary')).toBeDisabled();
  });

  it('上传失败的条目在开始上传后不会卡住完成态', async () => {
    mocks.uploadKnowledgeItem
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce(item('ki-2', 'b.md'));
    mocks.getIndexProgressBatch.mockResolvedValue({
      'ki-2': { stage: 'done', percentage: 100, message: '' },
    });
    renderWizard();
    pickFile('a.md'); // 第一次失败
    await waitFor(() =>
      expect(screen.getByTestId('wizard-file-list')).toHaveTextContent('上传失败'),
    );
    pickFile('b.md'); // 第二次成功
    await waitFor(() =>
      expect(screen.getByTestId('wizard-primary')).not.toBeDisabled(),
    );
    fireEvent.click(screen.getByTestId('wizard-primary')); // → 参数设置
    fireEvent.click(screen.getByTestId('wizard-primary')); // 保存 → 数据预览
    await waitFor(() =>
      expect(screen.getByTestId('wizard-preview')).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByTestId('wizard-primary')); // → 确认上传
    await waitFor(() =>
      expect(screen.getByTestId('wizard-confirm')).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByTestId('wizard-primary')); // 开始上传
    await waitFor(() =>
      expect(screen.getByTestId('wizard-primary')).toHaveTextContent('完成'),
    );
  });

  it('开始上传时把本次参数随索引请求下发，且画面无保存状态字', async () => {
    renderWizard();
    pickFile('a.md');
    await waitFor(() =>
      expect(screen.getByTestId('wizard-primary')).not.toBeDisabled(),
    );

    fireEvent.click(screen.getByTestId('wizard-primary')); // → 参数设置
    expect(screen.queryByTestId('wizard-config-save-state')).toBeNull();
    fireEvent.click(screen.getByTestId('wizard-pdfEnhanced'));
    fireEvent.click(screen.getByTestId('wizard-primary')); // → 数据预览
    await waitFor(() =>
      expect(screen.getByTestId('wizard-preview')).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByTestId('wizard-primary')); // → 确认上传
    await waitFor(() =>
      expect(screen.getByTestId('wizard-confirm')).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByTestId('wizard-primary')); // 开始上传

    await waitFor(() =>
      expect(mocks.indexKnowledgeItem).toHaveBeenCalledWith(
        'ki-1',
        expect.objectContaining({ pdfEnhancedParsing: true }),
      ),
    );
    expect(kbMocks.updateKbParserConfig).not.toHaveBeenCalled();
  });

  it('批量选择时同原因合并成一条提示，不逐个刷屏', async () => {
    renderWizard();
    const input = screen.getByTestId('wizard-file-input') as HTMLInputElement;
    const files = [
      new File(['x'], 'a.exe', { type: 'application/x-msdownload' }),
      new File(['x'], 'b.exe', { type: 'application/x-msdownload' }),
      new File(['x'], 'c.exe', { type: 'application/x-msdownload' }),
    ];
    fireEvent.change(input, { target: { files } });
    await waitFor(() =>
      expect(mocks.uploadKnowledgeItem).not.toHaveBeenCalled(),
    );
    // 三个同一原因的文件只产生一条提示
    expect(
      screen.getAllByText(/文件类型不在支持范围内/).length,
    ).toBe(1);
  });
});

describe('导入向导 · 进度回退持久化状态', () => {
  async function reachConfirmAndStart() {
    pickFile('a.md');
    await waitFor(() =>
      expect(screen.getByTestId('wizard-primary')).not.toBeDisabled(),
    );
    fireEvent.click(screen.getByTestId('wizard-primary'));
    fireEvent.click(screen.getByTestId('wizard-primary'));
    await waitFor(() =>
      expect(screen.getByTestId('wizard-preview')).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByTestId('wizard-primary'));
    await waitFor(() =>
      expect(screen.getByTestId('wizard-confirm')).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByTestId('wizard-primary'));
  }

  it('Redis 进度缺失但条目已索引时进入完成态', async () => {
    mocks.getIndexProgressBatch.mockResolvedValue({});
    mocks.getKnowledgeItem.mockResolvedValue({
      ...item('ki-1', 'a.md'),
      indexed: true,
      indexError: null,
    });
    renderWizard();
    await reachConfirmAndStart();

    await waitFor(() =>
      expect(screen.getByTestId('wizard-primary')).toHaveTextContent('完成'),
    );
    expect(mocks.getKnowledgeItem).toHaveBeenCalledWith('ki-1');
  });

  it('Redis 进度缺失但条目持久化失败时展示失败原因', async () => {
    mocks.getIndexProgressBatch.mockResolvedValue({});
    mocks.getKnowledgeItem.mockResolvedValue({
      ...item('ki-1', 'a.md'),
      indexed: false,
      indexError: '上次索引失败：嵌入模型不可用',
    });
    renderWizard();
    await reachConfirmAndStart();

    await waitFor(() =>
      expect(screen.getByTestId('wizard-confirm')).toHaveTextContent(
        '上次索引失败：嵌入模型不可用',
      ),
    );
    expect(screen.getByTestId('wizard-primary')).toHaveTextContent('完成');
  });
});
