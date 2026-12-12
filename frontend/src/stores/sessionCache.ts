import type { ChatMessage, SessionItem } from '../types';
import type { Conversation } from '../types/studio';

export interface SessionCacheEntry {
  loaded: ChatMessage[];
  active: string | null;
}

export const SESSIONS_CACHE_KEY = 'ragbase-sessions-cache';
export const MODEL_STORAGE_KEY = 'ragbase-selected-model';
export const ACTIVE_CONV_KEY = 'ragbase-active-conv-id';
export const MODEL_CHANGED_EVENT = 'ragbase-model-changed';

// 会话列表渲染缓存：首帧先用本地缓存渲染（刷新丝滑，不等 auth 链），
// 后端列表返回后刷新覆盖（localStorage 会话管理）。
export function readSessionsCache(): SessionItem[] {
  try {
    const raw = localStorage.getItem(SESSIONS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeSessionsCache(items: SessionItem[]): void {
  try {
    // 乐观占位（temp）不落盘：刷新后以 server 为准
    localStorage.setItem(
      SESSIONS_CACHE_KEY,
      JSON.stringify(items.filter((s) => !s.temp)),
    );
  } catch {
    // 配额满/隐私模式：本次缓存不落盘，当前页面仍用内存列表；
    // 刷新后回落上次缓存（或空列表），待 server 响应覆盖。
  }
}

export function readStoredModel(): string {
  try {
    return localStorage.getItem(MODEL_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function readActiveConvId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_CONV_KEY);
  } catch {
    return null;
  }
}

export function persistActiveConvId(convId: string | null): void {
  try {
    if (convId) localStorage.setItem(ACTIVE_CONV_KEY, convId);
    else localStorage.removeItem(ACTIVE_CONV_KEY);
  } catch {
    // 写入失败：URL 才是会话标识的单一事实源，本键仅在无 sessionId 的首帧
    // 参与 restoring 判定；失败最坏影响一次加载占位，会话加载与列表不受影响。
  }
}

export function toConversation(s: SessionItem): Conversation {
  return {
    id: s.id,
    title: s.title,
    createdAt: s.created_at || '',
    updatedAt: s.updated_at || '',
    messages: [],
    isPinned: s.is_pinned ?? false,
    runCount: s.run_count ?? 0,
  };
}

// ── LRU + TTL 内存缓存 ──────────────────────────────────────────────
// 限制内存占用，并自动淘汰过期条目。
const CACHE_MAX = 500;
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes

interface CacheNode {
  key: string;
  value: SessionCacheEntry;
  expiresAt: number;
}

const cache = new Map<string, CacheNode>();
let accessOrder: string[] = []; // LRU tracking (oldest first)

function evict(): void {
  // 删除过期条目
  const now = Date.now();
  for (const [key, node] of cache) {
    if (node.expiresAt <= now) {
      cache.delete(key);
      accessOrder = accessOrder.filter((k) => k !== key);
    }
  }
  // 限制最大容量（移除最近最少使用的条目）
  while (cache.size > CACHE_MAX) {
    const lruKey = accessOrder.shift();
    if (lruKey) cache.delete(lruKey);
  }
}

function touch(key: string): void {
  accessOrder = accessOrder.filter((k) => k !== key);
  accessOrder.push(key);
}

export function getSessionCache(convId: string): SessionCacheEntry | undefined {
  evict();
  const node = cache.get(convId);
  if (!node) return undefined;
  if (node.expiresAt <= Date.now()) {
    cache.delete(convId);
    accessOrder = accessOrder.filter((k) => k !== convId);
    return undefined;
  }
  touch(convId);
  return node.value;
}

export function setSessionCache(
  convId: string,
  entry: SessionCacheEntry,
): void {
  evict();
  cache.set(convId, {
    key: convId,
    value: entry,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
  touch(convId);
}

export function invalidateSessionCache(
  convId: string | null | undefined,
): void {
  if (convId) {
    cache.delete(convId);
    accessOrder = accessOrder.filter((k) => k !== convId);
  }
}
