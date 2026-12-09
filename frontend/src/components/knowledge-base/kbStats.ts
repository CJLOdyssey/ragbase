import type { KnowledgeItem } from '../../types/knowledgeItems';

export interface KbStat {
  knowledgeItemCount: number;
  indexedCount: number;
}

export const EMPTY_STAT: KbStat = { knowledgeItemCount: 0, indexedCount: 0 };

/** 根据完整资源列表计算出的每个 KB 的资源/已索引统计。 */
export function computePerKb(
  knowledgeItems: KnowledgeItem[],
): Map<string, KbStat> {
  const map = new Map<string, KbStat>();
  for (const a of knowledgeItems) {
    if (!a.knowledgeBaseId) continue;
    const cur = map.get(a.knowledgeBaseId) ?? { ...EMPTY_STAT };
    cur.knowledgeItemCount += 1;
    if (a.indexed) cur.indexedCount += 1;
    map.set(a.knowledgeBaseId, cur);
  }
  return map;
}
