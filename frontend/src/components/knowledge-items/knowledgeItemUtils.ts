import { STATUS_COLORS } from '../shared/statusColors';
import type { KnowledgeItem } from '../../types/knowledgeItems';
import type { IndexProgress } from '@/data/knowledge_items';

export interface IndexingEntry {
  id: string;
  deadline: number;
}

export type KnowledgeItemStatus =
  'indexed' | 'processing' | 'failed' | 'pending' | 'noIndex';

export const STATUS_OPTIONS: readonly KnowledgeItemStatus[] = [
  'indexed',
  'processing',
  'failed',
  'pending',
  'noIndex',
] as const;

export const FORMAT_OPTIONS = [
  'pdf',
  'txt',
  'md',
  'docx',
  'xlsx',
  'csv',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'doc',
  'xls',
  'ppt',
  'pptx',
  'html',
  'htm',
] as const;
export type FormatOption = (typeof FORMAT_OPTIONS)[number];

export const FORMAT_REGISTRY: Record<
  string,
  { label: string; category: 'document' | 'image' | 'data' }
> = {
  pdf: { label: 'PDF', category: 'document' },
  txt: { label: 'TXT', category: 'document' },
  md: { label: 'MD', category: 'document' },
  doc: { label: 'DOC', category: 'document' },
  docx: { label: 'DOCX', category: 'document' },
  xlsx: { label: 'XLSX', category: 'document' },
  xls: { label: 'XLS', category: 'data' },
  csv: { label: 'CSV', category: 'document' },
  html: { label: 'HTML', category: 'document' },
  htm: { label: 'HTM', category: 'document' },
  ppt: { label: 'PPT', category: 'document' },
  pptx: { label: 'PPTX', category: 'document' },
  png: { label: 'PNG', category: 'image' },
  jpg: { label: 'JPG', category: 'image' },
  jpeg: { label: 'JPEG', category: 'image' },
  webp: { label: 'WEBP', category: 'image' },
  gif: { label: 'GIF', category: 'image' },
  bmp: { label: 'BMP', category: 'image' },
};

export type TimeRange = 'all' | 'today' | '7d' | '30d' | 'custom';
export const TIME_RANGES: {
  value: TimeRange;
  labelKey: string;
  defaultLabel: string;
}[] = [
  { value: 'all', labelKey: 'knowledgeItems.filter.timeAll', defaultLabel: '全部' },
  { value: 'today', labelKey: 'knowledgeItems.filter.timeToday', defaultLabel: '今天' },
  { value: '7d', labelKey: 'knowledgeItems.filter.time7d', defaultLabel: '最近7天' },
  { value: '30d', labelKey: 'knowledgeItems.filter.time30d', defaultLabel: '最近30天' },
  {
    value: 'custom',
    labelKey: 'knowledgeItems.filter.timeCustom',
    defaultLabel: '自定义范围',
  },
];

export function resolveTimeRange(
  range: TimeRange,
  customFrom: string,
  customTo: string,
): { from: number | null; to: number | null } {
  const now = new Date();
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  if (range === 'all') return { from: null, to: null };
  if (range === 'today')
    return { from: startOfToday.getTime(), to: endOfToday.getTime() };
  if (range === '7d') {
    const from = new Date(startOfToday);
    from.setDate(from.getDate() - 6);
    return { from: from.getTime(), to: endOfToday.getTime() };
  }
  if (range === '30d') {
    const from = new Date(startOfToday);
    from.setDate(from.getDate() - 29);
    return { from: from.getTime(), to: endOfToday.getTime() };
  }
  if (range === 'custom') {
    const from = customFrom ? new Date(customFrom).getTime() : null;
    const to = customTo
      ? new Date(new Date(customTo).setHours(23, 59, 59, 999)).getTime()
      : null;
    return { from, to };
  }
  return { from: null, to: null };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function getExt(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
}

const ACCENT = 'var(--color-accent)';

const EXT_COLORS: Record<string, string> = {
  txt: STATUS_COLORS.blue,
  md: STATUS_COLORS.green,
  pdf: STATUS_COLORS.red,
  doc: ACCENT,
  docx: ACCENT,
  xls: STATUS_COLORS.green,
  xlsx: STATUS_COLORS.green,
  csv: STATUS_COLORS.amber,
  html: STATUS_COLORS.blue,
  htm: STATUS_COLORS.blue,
  ppt: STATUS_COLORS.amber,
  pptx: STATUS_COLORS.amber,
  png: STATUS_COLORS.violet,
  jpg: STATUS_COLORS.violet,
  jpeg: STATUS_COLORS.violet,
  webp: STATUS_COLORS.violet,
  gif: STATUS_COLORS.violet,
  bmp: STATUS_COLORS.violet,
};

export function extColorOf(ext: string): string {
  return EXT_COLORS[ext] ?? ACCENT;
}

export function isLiveIndexing(
  knowledge_item: KnowledgeItem,
  indexing: IndexingEntry[],
): boolean {
  const now = Date.now();
  return indexing.some((i) => i.id === knowledge_item.id && i.deadline > now);
}

const ACTIVE_INDEX_STATUSES = new Set(['queued', 'processing']);

/** 后端持久化的进行中状态，跨页面刷新/重新进入仍可恢复轮询。 */
export function hasActiveIndexStatus(knowledge_item: KnowledgeItem): boolean {
  return Boolean(
    knowledge_item.indexStatus &&
      ACTIVE_INDEX_STATUSES.has(knowledge_item.indexStatus),
  );
}

export function isIndexInFlight(
  knowledge_item: KnowledgeItem,
  indexing: IndexingEntry[],
): boolean {
  return hasActiveIndexStatus(knowledge_item) || isLiveIndexing(knowledge_item, indexing);
}

export function getKnowledgeItemStatus(
  knowledge_item: KnowledgeItem,
  indexing: IndexingEntry[],
  progress?: IndexProgress | null,
): KnowledgeItemStatus {
  // 图片与历史遗留的 data 类型条目不进入向量索引；直接显示“无需索引”。
  // 注：CSV/XLSX 现由后端按 document 入库并正常索引。
  if (
    knowledge_item.knowledgeItemType === 'image' ||
    knowledge_item.knowledgeItemType === 'data'
  ) {
    return 'noIndex';
  }
  // 持久化的进行中状态优先于历史 indexed：重训提交后后端先清 indexed 并标 queued，
  // 即使列表缓存短暂保留旧 indexed=true，也不能把正在处理的任务显示成已完成。
  // 正在进行的重试同时覆盖缓存里尚未清掉的旧 indexError。
  if (hasActiveIndexStatus(knowledge_item) || isLiveIndexing(knowledge_item, indexing)) {
    return progress?.stage === 'failed' ? 'failed' : 'processing';
  }
  if (knowledge_item.indexed) return 'indexed';
  // 后端持久化的失败终态（Redis progress 10 分钟 TTL 过期后仍可见）
  if (knowledge_item.indexStatus === 'failed' || knowledge_item.indexError) return 'failed';
  // 仅显式 failed 阶段才算失败：120s 轮询 deadline 过期后 progressMap
  // 残留条目不代表失败（后端可能仍在索引），误标 failed 会永久红色 +
  // 误导重试；真实失败由后端 index_error 持久化兜底。
  if (progress?.stage === 'failed') return 'failed';
  return 'pending';
}

export interface KnowledgeItemStats {
  total: number;
  indexed: number;
  processing: number;
  failed: number;
  pending: number;
  totalBytes: number;
}

export function computeStats(
  knowledgeItems: KnowledgeItem[],
  indexing: IndexingEntry[],
  progressMap: Record<string, IndexProgress> = {},
): KnowledgeItemStats {
  let indexed = 0;
  let processing = 0;
  let failed = 0;
  let pending = 0;
  let totalBytes = 0;
  for (const a of knowledgeItems) {
    totalBytes += a.sizeBytes;
    // 图片与表格数据无需索引，不占用 pending/failed 计数，保持状态与操作对齐
    if (a.knowledgeItemType === 'image' || a.knowledgeItemType === 'data') {
      continue;
    }
    const status = getKnowledgeItemStatus(a, indexing, progressMap[a.id]);
    if (status === 'indexed') indexed += 1;
    else if (status === 'processing') processing += 1;
    else if (status === 'failed') failed += 1;
    else pending += 1;
  }
  return {
    total: knowledgeItems.length,
    indexed,
    processing,
    failed,
    pending,
    totalBytes,
  };
}
