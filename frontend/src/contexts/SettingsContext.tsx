import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { STORAGE_KEYS } from '../utils/storage';

export type Theme = 'dark' | 'light' | 'system';
export type AccentName = 'indigo' | 'blue' | 'teal' | 'violet' | 'rose';

export interface Settings {
  theme: Theme;
  fontSize: number;
  sendMode: 'enter' | 'ctrl-enter';
  accent: AccentName;
  reduceMotion: boolean;
}

/** 强调色预设：只覆盖 accent 两个 token，不引入第二套主题机制 */
export const ACCENT_PRESETS: Record<
  AccentName,
  { base: string; hover: string }
> = {
  indigo: { base: '#4f46e5', hover: '#4338ca' },
  blue: { base: '#2b5fd9', hover: '#1e4fc4' },
  teal: { base: '#0f766e', hover: '#115e59' },
  violet: { base: '#7c3aed', hover: '#6d28d9' },
  rose: { base: '#be123c', hover: '#9f1239' },
};

interface SettingsContextType {
  /** 已提交基线（持久化） */
  settings: Settings;
  /** 弹窗内的草稿：null 表示没有打开中的草稿 */
  draft: Settings | null;
  /** 当前生效值 = draft ?? settings，所有预览效果读这个 */
  effective: Settings;
  /** 直接提交（不经过草稿），供弹窗以外的调用方使用 */
  updateSettings: (updates: Partial<Settings>) => void;
  beginDraft: () => void;
  patchDraft: (updates: Partial<Settings>) => void;
  commitDraft: () => void;
  discardDraft: () => void;
}

export const defaultSettings: Settings = {
  theme: 'dark',
  fontSize: 14,
  sendMode: 'enter',
  accent: 'blue',
  reduceMotion: false,
};

/** 本地存储负载版本：字段增删或语义变化时递增，为迁移留口。 */
export const SETTINGS_STORAGE_VERSION = 1;

const THEME_VALUES: readonly Theme[] = ['dark', 'light', 'system'];
const SEND_MODE_VALUES: readonly Settings['sendMode'][] = [
  'enter',
  'ctrl-enter',
];

/**
 * 把任意来源（localStorage / 导入文件）的值收敛成合法 Settings：
 * 枚举走白名单、字号夹到 12–20、布尔只认 boolean。
 * 这是个纯函数，读取存储与导入设置共用同一套规则。
 */
export function sanitizeSettings(value: unknown): Settings {
  const source =
    value && typeof value === 'object'
      ? (value as Record<string, unknown>)
      : {};

  const theme = THEME_VALUES.includes(source.theme as Theme)
    ? (source.theme as Theme)
    : defaultSettings.theme;

  const sendMode = SEND_MODE_VALUES.includes(
    source.sendMode as Settings['sendMode'],
  )
    ? (source.sendMode as Settings['sendMode'])
    : defaultSettings.sendMode;

  const accent =
    typeof source.accent === 'string' &&
    Object.prototype.hasOwnProperty.call(ACCENT_PRESETS, source.accent)
      ? (source.accent as AccentName)
      : defaultSettings.accent;

  const rawFontSize =
    (typeof source.fontSize === 'number' && Number.isFinite(source.fontSize)) ||
    (typeof source.fontSize === 'string' && source.fontSize.trim() !== '')
      ? Number(source.fontSize)
      : Number.NaN;
  const fontSize = Number.isFinite(rawFontSize)
    ? Math.min(20, Math.max(12, Math.round(rawFontSize)))
    : defaultSettings.fontSize;

  const reduceMotion =
    typeof source.reduceMotion === 'boolean'
      ? source.reduceMotion
      : defaultSettings.reduceMotion;

  return { theme, fontSize, sendMode, accent, reduceMotion };
}

const SettingsContext = createContext<SettingsContextType | undefined>(
  undefined,
);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.SETTINGS);
      return saved ? sanitizeSettings(JSON.parse(saved)) : defaultSettings;
    } catch {
      return defaultSettings;
    }
  });
  const [draft, setDraft] = useState<Settings | null>(null);
  const effective = draft ?? settings;

  useEffect(() => {
    // 只持久化已提交的基线：草稿改动仅在内存预览，关闭弹窗即回滚。
    // 负载带 version：字段增删时可据此决定迁移策略（读取端始终走白名单校验）。
    try {
      localStorage.setItem(
        STORAGE_KEYS.SETTINGS,
        JSON.stringify({ ...settings, version: SETTINGS_STORAGE_VERSION }),
      );
    } catch {
      // 隐私模式/配额满 —— 设置仅在内存生效，刷新后回默认
    }
  }, [settings]);

  useEffect(() => {
    // 字号只缩放文字阶梯（--text-*），rem 基准固定 16px，布局不随字号放大。
    // 分母取 14：设置值即主文案实际字号（14px → --text-sm = 14px，比例 1）。
    // 保留 4 位小数，避免 12/14 这类除不尽的比例写出超长浮点串。
    document.documentElement.style.setProperty(
      '--fs-scale',
      String(Number((effective.fontSize / 14).toFixed(4))),
    );
  }, [effective.fontSize]);

  useEffect(() => {
    const preset = ACCENT_PRESETS[effective.accent] ?? ACCENT_PRESETS.blue;
    const root = document.documentElement;
    root.style.setProperty('--color-accent', preset.base);
    root.style.setProperty('--color-accent-hover', preset.hover);
  }, [effective.accent]);

  useEffect(() => {
    document.documentElement.classList.toggle(
      'reduce-motion',
      effective.reduceMotion,
    );
  }, [effective.reduceMotion]);

  useEffect(() => {
    const root = document.documentElement;
    const setThemeClass = (theme: Theme) => {
      root.classList.remove('dark');
      if (theme === 'dark') root.classList.add('dark');
      else if (theme === 'system') {
        if (window.matchMedia('(prefers-color-scheme: dark)').matches)
          root.classList.add('dark');
      }
    };
    const applyTheme = () => {
      if (document.startViewTransition) {
        document.startViewTransition(() => setThemeClass(effective.theme));
      } else {
        setThemeClass(effective.theme);
      }
    };
    applyTheme();

    if (effective.theme === 'system') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const onChange = () => setThemeClass('system');
      mq.addEventListener('change', onChange);
      return () => {
        mq.removeEventListener('change', onChange);
      };
    }
  }, [effective.theme]);

  const updateSettings = useCallback((updates: Partial<Settings>) => {
    setSettings((prev) => ({ ...prev, ...updates }));
  }, []);

  // 用 ref 读取最新基线，让草稿 API 保持稳定引用：
  // 弹窗的挂载/卸载副作用只跑一次，不会因设置提交而重新建草稿。
  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const beginDraft = useCallback(() => {
    setDraft((prev) => prev ?? settingsRef.current);
  }, []);

  const patchDraft = useCallback((updates: Partial<Settings>) => {
    setDraft((prev) => ({ ...(prev ?? settingsRef.current), ...updates }));
  }, []);

  const commitDraft = useCallback(() => {
    setDraft((current) => {
      if (current) setSettings(current);
      return null;
    });
  }, []);

  const discardDraft = useCallback(() => setDraft(null), []);

  const value = useMemo(
    () => ({
      settings,
      draft,
      effective,
      updateSettings,
      beginDraft,
      patchDraft,
      commitDraft,
      discardDraft,
    }),
    [
      settings,
      draft,
      effective,
      updateSettings,
      beginDraft,
      patchDraft,
      commitDraft,
      discardDraft,
    ],
  );

  return (
    <SettingsContext.Provider value={value}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used within SettingsProvider');
  return ctx;
}
