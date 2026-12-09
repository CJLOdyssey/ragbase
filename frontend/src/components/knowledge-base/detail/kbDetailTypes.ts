import type { RetrievalMethod } from '@/data/rag_test';

/** 详情页视图；配置能力仍保留在右侧信息栏，不再单独占 Tab。 */
export type KbDetailTab = 'dataset' | 'search';

export interface KbSearchConfig {
  topK: number;
  threshold: number;
  method: RetrievalMethod;
  rewrite: boolean;
  rerank: boolean;
  /** 单次检索注入上下文的最大 token 数（100–20000）。 */
  limit: number;
  tags: string[];
}

export const DEFAULT_SEARCH_CONFIG: KbSearchConfig = {
  topK: 10,
  threshold: 0.75,
  method: 'hybrid',
  rewrite: false,
  rerank: false,
  limit: 4000,
  tags: [],
};

export const DEFAULT_SEARCH_LIMIT = 4000;
export const MIN_SEARCH_LIMIT = 100;
export const MAX_SEARCH_LIMIT = 20000;
/** 与后端 rag_test.py 的 top_k 约束保持一致。 */
export const MIN_SEARCH_TOP_K = 1;
export const MAX_SEARCH_TOP_K = 20;

export const SEARCH_CONFIG_STORAGE_PREFIX = 'ragbase.kb.searchConfig.';

export function isKbDetailTab(value: string | null): value is KbDetailTab {
  return value === 'dataset' || value === 'search';
}

export function normalizeSearchConfig(value: unknown): KbSearchConfig {
  if (!value || typeof value !== 'object') return { ...DEFAULT_SEARCH_CONFIG };
  const raw = value as Partial<KbSearchConfig>;
  return {
    topK:
      typeof raw.topK === 'number' &&
      raw.topK >= MIN_SEARCH_TOP_K &&
      raw.topK <= MAX_SEARCH_TOP_K
        ? Math.round(raw.topK)
        : DEFAULT_SEARCH_CONFIG.topK,
    threshold:
      typeof raw.threshold === 'number' &&
      raw.threshold >= 0 &&
      raw.threshold <= 1
        ? raw.threshold
        : DEFAULT_SEARCH_CONFIG.threshold,
    method:
      raw.method === 'semantic' || raw.method === 'lexical'
        ? raw.method
        : 'hybrid',
    rewrite: raw.rewrite === true,
    rerank: raw.rerank === true,
    limit:
      typeof raw.limit === 'number' &&
      raw.limit >= MIN_SEARCH_LIMIT &&
      raw.limit <= MAX_SEARCH_LIMIT
        ? Math.round(raw.limit)
        : DEFAULT_SEARCH_CONFIG.limit,
    tags: Array.isArray(raw.tags)
      ? raw.tags.filter((tag): tag is string => typeof tag === 'string')
      : [],
  };
}
