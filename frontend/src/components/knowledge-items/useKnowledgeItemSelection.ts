import { useEffect, useMemo, useState } from 'react';
import type { KnowledgeItem } from '../../types/knowledgeItems';
import type { IndexProgress } from '@/data/knowledge_items';
import {
  computeStats,
  getKnowledgeItemStatus,
  resolveTimeRange,
  type IndexingEntry,
  type TimeRange,
} from './knowledgeItemUtils';
import { filterKnowledgeItems } from './useKnowledgeItemFilters';

interface SortCtx {
  indexing: IndexingEntry[];
  progressMap: Record<string, IndexProgress>;
}

const getTime = (a: KnowledgeItem) =>
  a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
const knowledge_itemStatus = (a: KnowledgeItem, ctx: SortCtx) =>
  getKnowledgeItemStatus(a, ctx.indexing, ctx.progressMap[a.id]);

const SORTERS: Record<
  string,
  (a: KnowledgeItem, b: KnowledgeItem, ctx: SortCtx) => number
> = {
  name: (a, b) => a.name.localeCompare(b.name),
  format: (a, b) =>
    (a.name.split('.').pop() || '').localeCompare(
      b.name.split('.').pop() || '',
    ),
  size: (a, b) => a.sizeBytes - b.sizeBytes,
  status: (a, b, ctx) =>
    knowledge_itemStatus(a, ctx).localeCompare(knowledge_itemStatus(b, ctx)),
  chunks: (a, b) => (a.chunkCount ?? -1) - (b.chunkCount ?? -1),
  updated: (a, b) => getTime(a) - getTime(b),
  usageCount: (a, b) =>
    a.usageCount !== b.usageCount
      ? a.usageCount - b.usageCount
      : getTime(a) - getTime(b),
  usage: (a, b) =>
    a.usageCount !== b.usageCount
      ? a.usageCount - b.usageCount
      : getTime(a) - getTime(b),
  lastUsed: (a, b) =>
    getTime(a) !== getTime(b)
      ? getTime(a) - getTime(b)
      : a.usageCount - b.usageCount,
  last_used: (a, b) =>
    getTime(a) !== getTime(b)
      ? getTime(a) - getTime(b)
      : a.usageCount - b.usageCount,
};

export function useKnowledgeItemSelection(
  knowledgeItems: KnowledgeItem[],
  indexing: IndexingEntry[],
  progressMap: Record<string, IndexProgress>,
) {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [formats, setFormats] = useState<string[]>([]);
  const [statuses, setStatuses] = useState<string[]>([]);
  // 知识库筛选：'all' | 'unassigned' | <kbId>
  const [kbFilter, setKbFilter] = useState('all');
  const [timeRange, setTimeRange] = useState<TimeRange>('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  // 默认按点击排序：点击次数 + 最近一次点击 均从高到低（全栈对齐 backend order_by）
  const [sortField, setSortField] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  const totalStats = useMemo(
    () => computeStats(knowledgeItems, indexing, progressMap),
    [knowledgeItems, indexing, progressMap],
  );
  const timeBounds = useMemo(
    () => resolveTimeRange(timeRange, customFrom, customTo),
    [timeRange, customFrom, customTo],
  );

  const getUpdatedTime = (a: KnowledgeItem) =>
    a.updatedAt ? new Date(a.updatedAt).getTime() : 0;

  const filterWith = (searchValue: string) =>
    filterKnowledgeItems(knowledgeItems, {
      search: searchValue,
      timeFrom: timeBounds.from,
      timeTo: timeBounds.to,
      formats,
      statuses,
      kbFilter,
      indexing,
      progressMap,
      getTime: getUpdatedTime,
    });

  const filteredKnowledgeItems = useMemo(
    () => filterWith(debouncedSearch),
    // filterWith 是每次渲染新建的内联箭头函数，getUpdatedTime 同理；把它写进 deps 会让
    // useMemo 每次渲染都失效。下方已列出 filterWith 实际读取的全部状态与入参，等价覆盖。
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      knowledgeItems,
      debouncedSearch,
      timeBounds,
      formats,
      statuses,
      kbFilter,
      indexing,
      progressMap,
    ],
  );

  const stats = useMemo(
    () => computeStats(filteredKnowledgeItems, indexing, progressMap),
    [filteredKnowledgeItems, indexing, progressMap],
  );

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const a of knowledgeItems) {
      const s = getKnowledgeItemStatus(a, indexing, progressMap[a.id]);
      counts[s] = (counts[s] ?? 0) + 1;
    }
    return counts;
  }, [knowledgeItems, indexing, progressMap]);

  const sortedKnowledgeItems = useMemo(() => {
    // 默认：最新一次点击优先，其次点击次数从高到低（全栈对齐 backend）
    if (!sortField) {
      return [...filteredKnowledgeItems].sort((a, b) => {
        const ta = getTime(a);
        const tb = getTime(b);
        if (tb !== ta) return tb - ta;
        return b.usageCount - a.usageCount;
      });
    }
    const dir = sortDir === 'asc' ? 1 : -1;
    const ctx: SortCtx = { indexing, progressMap };
    const cmp = SORTERS[sortField];
    if (!cmp) return filteredKnowledgeItems;
    return [...filteredKnowledgeItems].sort((a, b) => dir * cmp(a, b, ctx));
  }, [filteredKnowledgeItems, sortField, sortDir, indexing, progressMap]);

  const handleSort = (field: string) => {
    if (sortField !== field) {
      setSortField(field);
      setSortDir('asc');
      return;
    }
    if (sortDir === 'asc') {
      setSortDir('desc');
      return;
    }
    // 降序 -> 默认
    setSortField(null);
    setSortDir('asc');
  };

  const clearAll = () => {
    setSearch('');
    setFormats([]);
    setStatuses([]);
    setKbFilter('all');
    setTimeRange('all');
    setCustomFrom('');
    setCustomTo('');
  };

  return {
    search,
    setSearch,
    debouncedSearch,
    formats,
    setFormats,
    statuses,
    setStatuses,
    kbFilter,
    setKbFilter,
    timeRange,
    setTimeRange,
    customFrom,
    setCustomFrom,
    customTo,
    setCustomTo,
    sortField,
    sortDir,
    stats,
    totalStats,
    filteredKnowledgeItems,
    sortedKnowledgeItems,
    statusCounts,
    timeBounds,
    handleSort,
    clearAll,
  };
}
