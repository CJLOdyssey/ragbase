import {
  deleteKnowledgeItem,
  getIndexProgressBatch,
  indexKnowledgeItem,
  listKnowledgeItems,
  renameKnowledgeItem,
  uploadKnowledgeItem,
} from '../knowledgeItems';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock('../instance', () => ({ default: mockApi }));

beforeEach(() => {
  vi.resetAllMocks();
});

describe('listKnowledgeItems', { tags: ['unit'] }, () => {
  it('calls GET /knowledgeItems', async () => {
    const mockData = [
      {
        id: 'a1',
        name: 'doc.md',
        knowledge_item_type: 'document',
        size_bytes: 1024,
        usage_count: 0,
        indexed: false,
      },
    ];
    mockApi.get.mockResolvedValue({ data: { items: mockData, total: 1, page: 1, page_size: 100 } });

    const result = await listKnowledgeItems();

    expect(mockApi.get).toHaveBeenCalledWith('/knowledge-items', {
      params: { page: 1, page_size: 100 },
    });
    expect(result).toEqual(mockData);
  });
});

describe('getIndexProgressBatch', { tags: ['unit'] }, () => {
  it('calls the batch endpoint with comma-separated ids', async () => {
    const progress = { a1: { stage: 'chunking', percentage: 50, message: '' } };
    mockApi.get.mockResolvedValue({ data: { progress } });

    const result = await getIndexProgressBatch(['a1', 'a2']);

    expect(mockApi.get).toHaveBeenCalledWith('/knowledge-items/progress/batch', {
      params: { ids: 'a1,a2' },
    });
    expect(result).toEqual(progress);
  });

  it('skips the request when no ids are given', async () => {
    expect(await getIndexProgressBatch([])).toEqual({});
    expect(mockApi.get).not.toHaveBeenCalled();
  });
});

describe('uploadKnowledgeItem', { tags: ['unit'] }, () => {
  it('calls POST /knowledgeItems with form data', async () => {
    const file = new File(['x'], 'a.md', { type: 'text/markdown' });
    const mockData = { id: 'a1' };
    mockApi.post.mockResolvedValue({ data: mockData });

    const result = await uploadKnowledgeItem(file);

    const [url, form, config] = mockApi.post.mock.calls[0];
    expect(url).toBe('/knowledge-items');
    expect(form).toBeInstanceOf(FormData);
    expect((form as FormData).get('file')).toBe(file);
    // 覆盖实例默认的 application/json，使 axios 选择
    // FormData 分支并自行设置 multipart 边界。
    expect(config.headers['Content-Type']).toBeUndefined();
    expect(result).toEqual(mockData);
  });

  it('appends name when provided', async () => {
    const file = new File(['x'], 'a.md', { type: 'text/markdown' });
    mockApi.post.mockResolvedValue({ data: { id: 'a1' } });

    await uploadKnowledgeItem(file, 'custom');

    const form = mockApi.post.mock.calls[0][1] as FormData;
    expect(form.get('name')).toBe('custom');
  });

  it('appends knowledge_base_id when target KB is provided', async () => {
    const file = new File(['x'], 'a.md', { type: 'text/markdown' });
    mockApi.post.mockResolvedValue({ data: { id: 'a1', knowledgeBaseId: 'kb-1' } });

    await uploadKnowledgeItem(file, undefined, undefined, 'kb-1');

    const form = mockApi.post.mock.calls[0][1] as FormData;
    expect(form.get('knowledge_base_id')).toBe('kb-1');
  });
});

describe('renameKnowledgeItem', { tags: ['unit'] }, () => {
  it('calls PUT /knowledge-items/:id with name param', async () => {
    const mockData = { id: 'a1', name: 'new.md' };
    mockApi.put.mockResolvedValue({ data: mockData });

    const result = await renameKnowledgeItem('a1', 'new.md');

    expect(mockApi.put).toHaveBeenCalledWith('/knowledge-items/a1', undefined, {
      params: { name: 'new.md' },
    });
    expect(result).toEqual(mockData);
  });
});

describe('deleteKnowledgeItem', { tags: ['unit'] }, () => {
  it('calls DELETE /knowledge-items/:id', async () => {
    mockApi.delete.mockResolvedValue({ data: { deleted: true } });

    const result = await deleteKnowledgeItem('a1');

    expect(mockApi.delete).toHaveBeenCalledWith('/knowledge-items/a1');
    expect(result).toEqual({ deleted: true });
  });
});

describe('indexKnowledgeItem', { tags: ['unit'] }, () => {
  it('calls POST /knowledge-items/:id/index', async () => {
    const mockData = { indexed: true, chunks: 3 };
    mockApi.post.mockResolvedValue({ data: mockData });

    const result = await indexKnowledgeItem('a1');

    expect(mockApi.post).toHaveBeenCalledWith('/knowledge-items/a1/index');
    expect(result).toEqual(mockData);
  });

  it('sends parse options as the request body when provided', async () => {
    mockApi.post.mockResolvedValue({ data: { indexed: true, chunks: 3 } });

    await indexKnowledgeItem('a1', { chunkSize: 512, overlap: 64 });

    expect(mockApi.post).toHaveBeenCalledWith('/knowledge-items/a1/index', {
      chunkSize: 512,
      overlap: 64,
    });
  });
});
