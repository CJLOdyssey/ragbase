/**
 * StorageManager — 本地存储统一入口。
 *
 * 消费者通过此入口读写 localStorage，无需关心底层适配器。
 */
import type { StorageAdapter } from './StorageAdapter';
import { LocalStorageAdapter } from './StorageAdapter';

// ═══════════════════════════════════════════════════════════════════
// 受管理的 localStorage 键
// ═══════════════════════════════════════════════════════════════════

export const STORAGE_KEYS = {
  SELECTED_MODEL: 'ragbase-selected-model',
  RECENT_MODELS: 'ragbase-recent-models',
  CONVERSATIONS: 'ragbase-conversations',
  SESSIONS_CACHE: 'ragbase-sessions-cache',
  SETTINGS: 'ragbase-settings',
  LANGUAGE: 'language',
} as const;

// ═══════════════════════════════════════════════════════════════════
// StorageManager（外观模式）
// ═══════════════════════════════════════════════════════════════════

export class StorageManager {
  private storage: StorageAdapter;

  constructor(storage?: StorageAdapter) {
    this.storage = storage ?? new LocalStorageAdapter();
  }

  clearSession(): void {
    this.storage.removeItem(STORAGE_KEYS.SELECTED_MODEL);
    this.storage.removeItem(STORAGE_KEYS.RECENT_MODELS);
    this.storage.removeItem(STORAGE_KEYS.CONVERSATIONS);
    this.storage.removeItem(STORAGE_KEYS.SESSIONS_CACHE);
  }

  // ── 通用键值操作 (LoD: 消费者不应频繁使用) ────────────────────

  get(key: string): string | null {
    return this.storage.getItem(key);
  }

  set(key: string, value: string): void {
    this.storage.setItem(key, value);
  }

  remove(key: string): void {
    this.storage.removeItem(key);
  }
}

// ═══════════════════════════════════════════════════════════════════
// 全局单例
// ═══════════════════════════════════════════════════════════════════

let _instance: StorageManager | null = null;

export function getStorageManager(): StorageManager {
  if (!_instance) _instance = new StorageManager();
  return _instance;
}
