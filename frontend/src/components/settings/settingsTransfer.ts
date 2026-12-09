import {
  sanitizeSettings,
  SETTINGS_STORAGE_VERSION,
  type Settings,
} from '../../contexts/SettingsContext';

/**
 * 设置导出/导入的序列化契约。
 *
 * 导出文件只包含本机偏好（主题、字号、强调色、发送方式、减少动效），
 * 不含语言：语言是即时生效项，导入时无法走「草稿 → 保存」流程。
 * 导入端与 localStorage 读取共用 sanitizeSettings，坏值一律收敛。
 */
export interface SettingsExportPayload {
  app: 'ragbase';
  kind: 'settings';
  version: number;
  exportedAt: string;
  settings: Settings;
}

const KNOWN_KEYS = new Set([
  'theme',
  'fontSize',
  'sendMode',
  'accent',
  'reduceMotion',
]);

export function serializeSettings(settings: Settings): string {
  const payload: SettingsExportPayload = {
    app: 'ragbase',
    kind: 'settings',
    version: SETTINGS_STORAGE_VERSION,
    exportedAt: new Date().toISOString(),
    settings,
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

/**
 * 解析导入文件。兼容两种结构：导出信封 `{ settings: {...} }` 与扁平对象。
 * 至少要命中一个已知字段，避免把任意 JSON 静默当成「全部默认」导入。
 */
export function parseSettingsFile(text: string): Settings {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('settings-import:invalid-json');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('settings-import:invalid-shape');
  }

  const candidate =
    'settings' in parsed ? (parsed as { settings?: unknown }).settings : parsed;
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    throw new Error('settings-import:invalid-shape');
  }

  const keys = Object.keys(candidate as Record<string, unknown>);
  if (!keys.some((key) => KNOWN_KEYS.has(key))) {
    throw new Error('settings-import:no-settings');
  }

  return sanitizeSettings(candidate);
}

/** 导出文件名：固定前缀 + 日期，避免同名覆盖。 */
export function settingsExportFileName(): string {
  const today = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `ragbase-settings-${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}.json`;
}
