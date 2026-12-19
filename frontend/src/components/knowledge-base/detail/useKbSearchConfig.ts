import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import {
  DEFAULT_SEARCH_CONFIG,
  SEARCH_CONFIG_STORAGE_PREFIX,
  normalizeSearchConfig,
  type KbSearchConfig,
} from './kbDetailTypes';

/** 存储键带账号维度，避免同一浏览器切换账号后串用检索配置。 */
export function searchConfigStorageKey(owner: string, kbId: string): string {
  return `${SEARCH_CONFIG_STORAGE_PREFIX}${owner}.${kbId}`;
}

function readConfig(owner: string, kbId: string): KbSearchConfig {
  try {
    const raw = window.localStorage.getItem(
      searchConfigStorageKey(owner, kbId),
    );
    return raw ? normalizeSearchConfig(JSON.parse(raw)) : { ...DEFAULT_SEARCH_CONFIG };
  } catch {
    return { ...DEFAULT_SEARCH_CONFIG };
  }
}

/**
 * 搜索配置按知识库维度保存在本地：这是“搜索测试”的浏览器侧参数，
 * 不写后端、不影响索引。跨设备不同步，符合方案中的 localStorage 约定。
 */
export function useKbSearchConfig(kbId: string) {
  const { user } = useAuth();
  const owner = user?.userId ?? 'anonymous';
  const [config, setConfigState] = useState<KbSearchConfig>(() =>
    readConfig(owner, kbId),
  );

  useEffect(() => {
    setConfigState(readConfig(owner, kbId));
  }, [owner, kbId]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        searchConfigStorageKey(owner, kbId),
        JSON.stringify(config),
      );
    } catch {
      // 隐私模式或配额满时静默降级：测试仍可使用内存中的配置。
    }
  }, [owner, kbId, config]);

  const setConfig = useCallback((next: KbSearchConfig) => {
    setConfigState(normalizeSearchConfig(next));
  }, []);

  const resetConfig = useCallback(() => {
    setConfigState({ ...DEFAULT_SEARCH_CONFIG });
  }, []);

  return { config, setConfig, resetConfig };
}
