// 接口 + 实现 (DIP)
export type { StorageAdapter } from './StorageAdapter';
export { LocalStorageAdapter, MemoryStorageAdapter } from './StorageAdapter';

// 组合入口 (Facade)
export { StorageManager, STORAGE_KEYS, getStorageManager } from './StorageManager';
