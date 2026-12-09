import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import commonEn from './locales/en-US/common.json';
import commonZh from './locales/zh-CN/common.json';

type Translation = Record<string, unknown>;

const NAMESPACES = [
  'api',
  'knowledgeItems',
  'settings',
  'monitoring',
  'knowledge-base',
  'retrieval-logs',
  'admin',
] as const;
type Namespace = (typeof NAMESPACES)[number];

const loaders: Record<string, () => Promise<{ default: Translation }>> = {
  'zh-CN/api': () => import('./locales/zh-CN/api.json'),
  'zh-CN/knowledgeItems': () => import('./locales/zh-CN/knowledgeItems.json'),
  'zh-CN/settings': () => import('./locales/zh-CN/settings.json'),
  'zh-CN/monitoring': () => import('./locales/zh-CN/monitoring.json'),
  'zh-CN/knowledge-base': () => import('./locales/zh-CN/knowledge-base.json'),
  'zh-CN/retrieval-logs': () => import('./locales/zh-CN/retrieval-logs.json'),
  'zh-CN/admin': () => import('./locales/zh-CN/admin.json'),
  'en-US/api': () => import('./locales/en-US/api.json'),
  'en-US/knowledgeItems': () => import('./locales/en-US/knowledgeItems.json'),
  'en-US/settings': () => import('./locales/en-US/settings.json'),
  'en-US/monitoring': () => import('./locales/en-US/monitoring.json'),
  'en-US/knowledge-base': () => import('./locales/en-US/knowledge-base.json'),
  'en-US/retrieval-logs': () => import('./locales/en-US/retrieval-logs.json'),
  'en-US/admin': () => import('./locales/en-US/admin.json'),
};

const loaded = new Set<string>();

async function loadNamespace(lng: string, ns: Namespace): Promise<void> {
  const key = `${lng}/${ns}`;
  if (loaded.has(key)) return;
  const loader = loaders[key];
  if (!loader) return;
  const { default: resources } = await loader();
  i18n.addResourceBundle(lng, 'translation', resources, true, true);
  loaded.add(key);
}

async function loadAllNamespaces(lng: string): Promise<void> {
  await Promise.all(NAMESPACES.map((ns) => loadNamespace(lng, ns)));
}

// 存储不可用（隐私模式/SSR）时降级默认语言，模块初始化不抛错。
let saved: string | null = null;
if (typeof window !== 'undefined') {
  try {
    saved = localStorage.getItem('language');
  } catch {
    saved = null;
  }
}
const legacyMap: Record<string, string> = { en: 'en-US' };
const lang = saved ? legacyMap[saved] || saved : 'zh-CN';

const LANG_TO_HTML: Record<string, string> = {
  'zh-CN': 'zh-CN',
  'en-US': 'en',
};

void i18n.use(initReactI18next).init({
  resources: {
    'zh-CN': { translation: commonZh },
    'en-US': { translation: commonEn },
  },
  lng: lang,
  fallbackLng: 'zh-CN',
  interpolation: {
    escapeValue: false,
    prefix: '{{',
    suffix: '}}',
  },
});

// 其余命名空间异步补齐，首屏只加载 common。
void loadAllNamespaces(lang).catch(() => {});

if (typeof document !== 'undefined') {
  document.documentElement.lang = LANG_TO_HTML[i18n.language] || i18n.language;
}

let switchSeq = 0;

export function changeLanguage(lng: string) {
  try {
    localStorage.setItem('language', lng);
  } catch {
    // 存储不可用 —— 语言切换仅在当前会话生效
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = LANG_TO_HTML[lng] || lng;
  }
  // 先补齐目标语言的命名空间再切：若先切语言，languageChanged 会在资源到达前
  // 触发，组件按 fallback 渲染成旧语言，而资源注入不会触发重渲染，界面会一直
  // 停在旧语言直到刷新。
  const seq = ++switchSeq;
  void loadAllNamespaces(lng)
    .catch(() => {})
    .then(() => {
      if (seq === switchSeq) void i18n.changeLanguage(lng);
    });
}

export function getCurrentLanguage(): string {
  return i18n.language;
}

export default i18n;
