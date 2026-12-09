import type { KnowledgeItem } from '../../types/knowledgeItems';
import type { KnowledgeBase } from '@/data/knowledge_bases';

export interface KbStat {
  knowledgeItemCount: number;
  indexedCount: number;
}

export const EMPTY_STAT: KbStat = { knowledgeItemCount: 0, indexedCount: 0 };

/** 根据完整资源列表计算出的每个 KB 的资源/已索引统计。 */
export function computePerKb(knowledgeItems: KnowledgeItem[]): Map<string, KbStat> {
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

/** 整体合计：存在时以后端的 knowledge_item_count 为准（权威值）。 */
export function computeTotals(
  kbs: KnowledgeBase[],
  perKb: Map<string, KbStat>,
): { totalKnowledgeItems: number; indexedRate: number } {
  let total = 0;
  let indexed = 0;
  for (const kb of kbs) {
    const s = perKb.get(kb.id) ?? EMPTY_STAT;
    total += kb.knowledgeItemCount ?? s.knowledgeItemCount;
    indexed += s.indexedCount;
  }
  // indexed 来自前端 knowledgeItems 列表、total 可能来自后端 kb.knowledgeItemCount，
  // 两 query 刷新时机不同（upload 只失效 ['knowledgeItems']）——混算可能瞬时 >100%，
  // 收敛到 100 并保底 0（口径说明：刷新后一致即回落真实值）。
  const rate = total > 0 ? Math.round((indexed / total) * 100) : 0;
  return {
    totalKnowledgeItems: total,
    indexedRate: Math.min(100, Math.max(0, rate)),
  };
}
