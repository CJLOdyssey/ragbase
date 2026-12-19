import type { KnowledgeItem } from '../../../types/knowledgeItems';
import {
  computeStats,
  getKnowledgeItemStatus,
  type IndexingEntry,
} from '../knowledgeItemUtils';
import { describe, expect, it } from 'vitest';

const DOC: KnowledgeItem = {
  id: 'a1',
  name: 'hello.pdf',
  knowledgeItemType: 'document',
  sizeBytes: 47,
  usageCount: 0,
  indexed: false,
};

const NO_INDEXING: IndexingEntry[] = [];

describe('getKnowledgeItemStatus — persisted indexError', () => {
  it('reports failed for an knowledge_item with a persisted indexError', () => {
    expect(
      getKnowledgeItemStatus(
        { ...DOC, indexError: 'startxref not found' },
        NO_INDEXING,
      ),
    ).toBe('failed');
  });

  it('still reports pending when no error and no progress', () => {
    expect(getKnowledgeItemStatus(DOC, NO_INDEXING)).toBe('pending');
  });

  it('live retry wins over a stale persisted error (processing)', () => {
    const live: IndexingEntry[] = [{ id: 'a1', deadline: Date.now() + 60_000 }];
    expect(getKnowledgeItemStatus({ ...DOC, indexError: 'old failure' }, live)).toBe(
      'processing',
    );
  });

  it('indexed beats a stale persisted error (retry succeeded)', () => {
    expect(
      getKnowledgeItemStatus(
        { ...DOC, indexed: true, indexError: 'old failure' },
        NO_INDEXING,
      ),
    ).toBe('indexed');
  });
});

describe('computeStats — persisted indexError counts as failed', () => {
  it('counts indexError knowledgeItems as failed without progressMap', () => {
    const stats = computeStats(
      [
        { ...DOC, id: 'a1', indexError: 'boom' },
        { ...DOC, id: 'a2' },
      ],
      NO_INDEXING,
    );
    expect(stats.failed).toBe(1);
    expect(stats.pending).toBe(1);
  });
});

describe('getKnowledgeItemStatus — 非文档类型不进入索引队列', () => {
  it('treats data and image items as noIndex', () => {
    expect(
      getKnowledgeItemStatus({ ...DOC, knowledgeItemType: 'data' }, NO_INDEXING),
    ).toBe('noIndex');
    expect(
      getKnowledgeItemStatus({ ...DOC, knowledgeItemType: 'image' }, NO_INDEXING),
    ).toBe('noIndex');
  });

  it('does not count data items as pending in stats', () => {
    const stats = computeStats(
      [
        { ...DOC, id: 'doc-1' },
        { ...DOC, id: 'data-1', knowledgeItemType: 'data' },
      ],
      NO_INDEXING,
    );
    expect(stats.pending).toBe(1);
    expect(stats.total).toBe(2);
  });
});


describe('getKnowledgeItemStatus — persisted indexStatus', () => {
  it('queued/processing wins over stale indexed=true', () => {
    expect(
      getKnowledgeItemStatus(
        { ...DOC, indexed: true, indexStatus: 'queued' },
        NO_INDEXING,
      ),
    ).toBe('processing');
    expect(
      getKnowledgeItemStatus(
        { ...DOC, indexed: true, indexStatus: 'processing' },
        NO_INDEXING,
      ),
    ).toBe('processing');
  });

  it('failed indexStatus without indexError still reports failed', () => {
    expect(
      getKnowledgeItemStatus({ ...DOC, indexStatus: 'failed' }, NO_INDEXING),
    ).toBe('failed');
  });
});

describe('computeStats — progress map consistency', () => {
  it('does not mark a non-failed progress entry as failed', () => {
    const stats = computeStats(
      [{ ...DOC, id: 'a1', indexStatus: 'processing' }],
      NO_INDEXING,
      { a1: { stage: 'embedding', percentage: 40, message: '' } },
    );
    expect(stats.processing).toBe(1);
    expect(stats.failed).toBe(0);
  });
});
