import type { KnowledgeItem } from '../../types/knowledgeItems';
import type { IndexProgress } from '@/data/knowledge_items';
import { getKnowledgeItemStatus, getExt, type IndexingEntry } from './knowledgeItemUtils';

export interface FilterOpts {
  search: string;
  timeFrom: number | null;
  timeTo: number | null;
  formats: string[];
  statuses: string[];
  /** 'all'/缺省 → 不过滤；'unassigned' → 仅未归属任何知识库的知识条目；具体 id → 仅该库知识条目 */
  kbFilter?: string;
  indexing: IndexingEntry[];
  progressMap: Record<string, IndexProgress>;
  getTime?: (a: KnowledgeItem) => number;
}

function formatDateForSearch(ts: number | null | undefined): string {
  if (!ts) return '';
  try {
    return new Date(ts).toISOString().slice(0, 10);
  } catch {
    return '';
  }
}

function matchSearch(
  a: KnowledgeItem,
  q: string,
  getTime?: (x: KnowledgeItem) => number,
): boolean {
  if (!q) return true;
  const nameHit = a.name.toLowerCase().includes(q);
  if (nameHit) return true;
  const ext = getExt(a.name);
  if (ext && ext.includes(q)) return true;
  if (getTime) {
    const dateStr = formatDateForSearch(getTime(a));
    if (dateStr.includes(q)) return true;
  }
  return false;
}

function matchFormat(a: KnowledgeItem, formats: string[]): boolean {
  if (formats.length === 0) return true;
  // 优先使用后端返回的 format 字段，否则从文件名推断
  const fmt = a.format || getExt(a.name);
  return formats.includes(fmt);
}

function matchStatus(
  a: KnowledgeItem,
  statuses: string[],
  indexing: IndexingEntry[],
  progressMap: Record<string, IndexProgress>,
): boolean {
  if (statuses.length === 0) return true;
  const s = getKnowledgeItemStatus(a, indexing, progressMap[a.id]);
  return statuses.includes(s);
}

function matchTime(
  a: KnowledgeItem,
  from: number | null,
  to: number | null,
  getTime?: (x: KnowledgeItem) => number,
): boolean {
  if (!getTime) return true;
  if (from === null && to === null) return true;
  const t = getTime(a);
  if (from !== null && t < from) return false;
  if (to !== null && t > to) return false;
  return true;
}

function matchKb(a: KnowledgeItem, kbFilter?: string): boolean {
  if (!kbFilter || kbFilter === 'all') return true;
  if (kbFilter === 'unassigned') return !a.knowledgeBaseId;
  return a.knowledgeBaseId === kbFilter;
}

export function filterKnowledgeItems(
  knowledgeItems: KnowledgeItem[],
  opts: FilterOpts,
): KnowledgeItem[] {
  const q = opts.search.trim().toLowerCase();
  return knowledgeItems.filter((a) => {
    if (!matchKb(a, opts.kbFilter)) return false;
    if (!matchSearch(a, q, opts.getTime)) return false;
    if (!matchFormat(a, opts.formats)) return false;
    if (!matchStatus(a, opts.statuses, opts.indexing, opts.progressMap))
      return false;
    if (!matchTime(a, opts.timeFrom, opts.timeTo, opts.getTime)) return false;
    return true;
  });
}
