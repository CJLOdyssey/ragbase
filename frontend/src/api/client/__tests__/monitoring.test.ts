import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchBadFeedback } from '../monitoring';

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
  },
}));

vi.mock('../instance', () => ({ default: mockApi }));

beforeEach(() => {
  vi.resetAllMocks();
});

describe('fetchBadFeedback', { tags: ['unit'] }, () => {
  it('normalizes the Pydantic camelCase response to the frontend shape', async () => {
    mockApi.get.mockResolvedValue({
      data: {
        items: [
          {
            feedbackId: 'fb-1',
            runId: 'run-1',
            query: '如何退货',
            answer: '……',
            createdAt: '2026-12-08T10:00:00+00:00',
            sources: [{ knowledge_item_id: 'ki-1', text: '退货政策' }],
            relatedKnowledgeBases: [{ id: 'kb-1', name: '售后知识库' }],
            review: {
              status: 'resolved',
              root_cause: 'retrieval_miss',
              note: '补充退货文档',
              updated_at: '2026-12-08T11:00:00+00:00',
            },
          },
        ],
        total: 1,
        page: 1,
        pageSize: 50,
      },
    });

    const result = await fetchBadFeedback({
      window_hours: 168,
      scope: 'me',
      page_size: 50,
    });

    expect(result.page_size).toBe(50);
    expect(result.items[0]).toMatchObject({
      feedback_id: 'fb-1',
      run_id: 'run-1',
      created_at: '2026-12-08T10:00:00+00:00',
      related_knowledge_bases: [{ id: 'kb-1', name: '售后知识库' }],
    });
  });
});
