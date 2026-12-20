import { describe, it, expect, beforeEach } from 'vitest';
import { StorageManager, STORAGE_KEYS } from '../storage/StorageManager';
import { MemoryStorageAdapter } from '../storage/StorageAdapter';

describe('StorageManager', () => {
  let adapter: MemoryStorageAdapter;
  let sm: StorageManager;

  beforeEach(() => {
    adapter = new MemoryStorageAdapter();
    sm = new StorageManager(adapter);
  });

  it('clearSession 清理用户本地缓存', () => {
    sm.set(STORAGE_KEYS.SELECTED_MODEL, 'model-1');
    sm.set(STORAGE_KEYS.CONVERSATIONS, '[1,2,3]');
    sm.clearSession();
    expect(adapter.getItem(STORAGE_KEYS.SELECTED_MODEL)).toBeNull();
    expect(adapter.getItem(STORAGE_KEYS.CONVERSATIONS)).toBeNull();
  });

  it('保留设置与语言偏好', () => {
    sm.set(STORAGE_KEYS.SETTINGS, '{"theme":"dark"}');
    sm.set(STORAGE_KEYS.LANGUAGE, 'zh-CN');
    sm.clearSession();
    expect(adapter.getItem(STORAGE_KEYS.SETTINGS)).toBe('{"theme":"dark"}');
    expect(adapter.getItem(STORAGE_KEYS.LANGUAGE)).toBe('zh-CN');
  });
});
