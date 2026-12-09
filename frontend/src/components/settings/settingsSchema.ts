import {
  ACCENT_PRESETS,
  type AccentName,
  type Settings,
} from '../../contexts/SettingsContext';

export const SETTINGS_TABS = [
  'general',
  'chat',
  'appearance',
  'security',
  'about',
] as const;

export type SettingsTab = (typeof SETTINGS_TABS)[number];

export interface SettingOption {
  value: string;
  labelKey: string;
}

interface FieldBase {
  key: keyof Settings;
  tab: SettingsTab;
  labelKey: string;
  descKey: string;
  /** 搜索别名：标题里没有但用户常用来找这一项的词（如「字号」之于字体大小）。 */
  keywords?: string[];
}

export interface ToggleField extends FieldBase {
  type: 'toggle';
}
export interface SelectField extends FieldBase {
  type: 'select';
  options: SettingOption[];
}
export interface RangeField extends FieldBase {
  type: 'range';
  min: number;
  max: number;
  step: number;
  unit?: string;
}
export interface SwatchField extends FieldBase {
  type: 'swatches';
  options: { value: AccentName; color: string; labelKey: string }[];
}

export type SettingField = ToggleField | SelectField | RangeField | SwatchField;

/**
 * 设置项定义：渲染、脏值计算、恢复默认都读同一份，
 * 新增设置项 = 加一条记录，不改弹窗结构。
 * 只保留「有消费方」的设置：autoSave / streamOutput / density 无实际生效链路，已移除。
 */
export const SETTING_FIELDS: SettingField[] = [
  {
    key: 'sendMode',
    tab: 'chat',
    type: 'select',
    labelKey: 'settings.sendMode',
    descKey: 'settings.sendModeDesc',
    keywords: ['发送', '快捷键', '回车', 'enter', 'ctrl', 'shortcut'],
    options: [
      { value: 'enter', labelKey: 'settings.enterSend' },
      { value: 'ctrl-enter', labelKey: 'settings.ctrlEnterSend' },
    ],
  },
  {
    key: 'reduceMotion',
    tab: 'general',
    type: 'toggle',
    labelKey: 'settings.reduceMotion',
    descKey: 'settings.reduceMotionDesc',
    keywords: ['动效', '动画', 'motion', 'animation'],
  },
  {
    key: 'theme',
    tab: 'appearance',
    type: 'select',
    labelKey: 'settings.theme',
    descKey: 'settings.themeDesc',
    keywords: ['主题', '深色', '浅色', '跟随系统', 'theme', 'dark', 'light'],
    options: [
      { value: 'dark', labelKey: 'settings.dark' },
      { value: 'light', labelKey: 'settings.light' },
      { value: 'system', labelKey: 'settings.system' },
    ],
  },
  {
    key: 'accent',
    tab: 'appearance',
    type: 'swatches',
    labelKey: 'settings.accentColor',
    descKey: 'settings.accentDesc',
    keywords: ['强调色', '主色', '颜色', 'accent', 'color'],
    options: (Object.keys(ACCENT_PRESETS) as AccentName[]).map((name) => ({
      value: name,
      color: ACCENT_PRESETS[name].base,
      labelKey: `settings.accent.${name}`,
    })),
  },
  {
    key: 'fontSize',
    tab: 'appearance',
    type: 'range',
    labelKey: 'settings.fontSize',
    descKey: 'settings.fontSizeDesc',
    keywords: ['字号', '字体', '大小', 'font', 'size'],
    min: 12,
    max: 20,
    step: 1,
    unit: 'px',
  },
];

export const FIELDS_BY_TAB = SETTINGS_TABS.reduce(
  (acc, tab) => {
    acc[tab] = SETTING_FIELDS.filter((field) => field.tab === tab);
    return acc;
  },
  {} as Record<SettingsTab, SettingField[]>,
);

/**
 * 不在 SETTING_FIELDS 里的可搜索项。
 * 语言走「即时生效」通道（不进草稿），但搜索、跳转、说明文案与普通设置项
 * 共用一套索引，否则搜「语言」永远搜不到——这是之前按 Tab 过滤时漏掉的。
 */
export interface ExtraSearchEntry {
  id: string;
  tab: SettingsTab;
  labelKey: string;
  descKey: string;
  /** 立即生效、不参与草稿保存 */
  immediate: boolean;
  keywords?: string[];
}

export const EXTRA_SEARCH_ENTRIES: ExtraSearchEntry[] = [
  {
    id: 'language',
    tab: 'general',
    labelKey: 'settings.language',
    descKey: 'settings.languageDesc',
    immediate: true,
    keywords: ['语言', '中文', 'english', 'language', 'lang'],
  },
];

export interface SearchEntry {
  id: string;
  tab: SettingsTab;
  labelKey: string;
  descKey: string;
  immediate?: boolean;
  keywords?: string[];
}

/** 全局搜索索引：跨 5 个 Tab，命中后可跳转对应面板。 */
export const SEARCH_ENTRIES: SearchEntry[] = [
  ...SETTING_FIELDS.map((field) => ({
    id: field.key as string,
    tab: field.tab,
    labelKey: field.labelKey,
    descKey: field.descKey,
    keywords: field.keywords,
  })),
  ...EXTRA_SEARCH_ENTRIES,
];
