import { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_SEARCH_CONFIG,
  SEARCH_CONFIG_STORAGE_PREFIX,
  normalizeSearchConfig,
  type KbSearchConfig,
} from './kbDetailTypes';

function readConfig(kbId: string): KbSearchConfig {
  try {
    const raw = window.localStorage.getItem(
      `${SEARCH_CONFIG_STORAGE_PREFIX}${kbId}`,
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
  const [config, setConfigState] = useState<KbSearchConfig>(() =>
    readConfig(kbId),
  );

  useEffect(() => {
    setConfigState(readConfig(kbId));
  }, [kbId]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        `${SEARCH_CONFIG_STORAGE_PREFIX}${kbId}`,
        JSON.stringify(config),
      );
    } catch {
      // 隐私模式或配额满时静默降级：测试仍可使用内存中的配置。
    }
  }, [kbId, config]);

  const setConfig = useCallback((next: KbSearchConfig) => {
    setConfigState(normalizeSearchConfig(next));
  }, []);

  const resetConfig = useCallback(() => {
    setConfigState({ ...DEFAULT_SEARCH_CONFIG });
  }, []);

  return { config, setConfig, resetConfig };
}
