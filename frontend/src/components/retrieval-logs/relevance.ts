import type {
  RetrievalLogItem,
  RetrievalLogSource,
} from '@/api/client/retrievalLogs';

/**
 * 低相关阈值与召回测试默认相似度阈值（0.75）保持一致：
 * 命中数量的“有召回”不等于“答得对”，列表需要把这类样本单独标出来。
 */
export const LOW_RELEVANCE_SIMILARITY = 0.75;

function similarities(sources: RetrievalLogSource[] | null): number[] {
  if (!sources) return [];
  return sources
    .map((source) => source.similarity)
    .filter((value): value is number => typeof value === 'number');
}

export function maxSimilarity(item: RetrievalLogItem): number | null {
  const values = similarities(item.sources);
  return values.length ? Math.max(...values) : null;
}

export function avgSimilarity(item: RetrievalLogItem): number | null {
  const values = similarities(item.sources);
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** 有命中但最高相似度低于阈值 —— “命中但不相关”的候选样本。 */
export function isLowRelevance(item: RetrievalLogItem): boolean {
  if (item.hitCount <= 0) return false;
  const top = maxSimilarity(item);
  return top !== null && top < LOW_RELEVANCE_SIMILARITY;
}

/** 一行日志涉及的知识库名（按来源顺序去重）；区分“无来源”与“未归类”。 */
export function knowledgeBaseNames(
  sources: RetrievalLogSource[] | null,
): string[] {
  if (!sources) return [];
  const names: string[] = [];
  for (const source of sources) {
    const name = source.knowledge_base_name;
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}
