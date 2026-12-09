export type ModelPurpose = 'chat' | 'embed' | 'rerank' | 'tts' | 'asr';

export const MODEL_PURPOSES: Array<{ value: ModelPurpose; label: string }> = [
  { value: 'chat', label: '语言模型' },
  { value: 'embed', label: '嵌入模型' },
  { value: 'rerank', label: '重排模型' },
  { value: 'tts', label: '语音合成' },
  { value: 'asr', label: '语音识别' },
];

export const PURPOSE_LABEL = Object.fromEntries(
  MODEL_PURPOSES.map((item) => [item.value, item.label]),
) as Record<ModelPurpose, string>;

const PURPOSE_TO_API_TYPE: Record<ModelPurpose, string> = {
  chat: 'llm',
  embed: 'embedding',
  rerank: 'rerank',
  tts: 'tts',
  asr: 'speech2text',
};

const API_TYPE_TO_PURPOSE: Record<string, ModelPurpose> = {
  llm: 'chat',
  embedding: 'embed',
  rerank: 'rerank',
  tts: 'tts',
  speech2text: 'asr',
};

export function modelTypeForApi(purpose: ModelPurpose): string {
  return PURPOSE_TO_API_TYPE[purpose];
}

/** 后端返回的模型类型（llm/embedding/...）→ 前端用途；未知返回 null。 */
export function purposeForApiType(raw?: string | null): ModelPurpose | null {
  if (!raw) return null;
  const mapped = API_TYPE_TO_PURPOSE[raw] || raw;
  return mapped in PURPOSE_LABEL ? (mapped as ModelPurpose) : null;
}

const PROVIDER_META: Record<
  string,
  { label: string; group: string; base: string }
> = {
  openai: {
    label: 'OpenAI',
    group: '直连供应商',
    base: 'https://api.openai.com/v1',
  },
  deepseek: {
    label: 'DeepSeek',
    group: '直连供应商',
    base: 'https://api.deepseek.com/v1',
  },
  moonshot: {
    label: 'Kimi（月之暗面）',
    group: '直连供应商',
    base: 'https://api.moonshot.cn/v1',
  },
  zhipu: {
    label: '智谱 GLM',
    group: '直连供应商',
    base: 'https://open.bigmodel.cn/api/paas/v4',
  },
  minimax: {
    label: 'MiniMax',
    group: '直连供应商',
    base: 'https://api.minimaxi.com/v1',
  },
  stepfun: {
    label: '阶跃星辰',
    group: '直连供应商',
    base: 'https://api.stepfun.com/v1',
  },
  xai: {
    label: 'xAI（Grok）',
    group: '直连供应商',
    base: 'https://api.x.ai/v1',
  },
  groq: {
    label: 'Groq',
    group: '直连供应商',
    base: 'https://api.groq.com/openai/v1',
  },
  mistral: {
    label: 'Mistral',
    group: '直连供应商',
    base: 'https://api.mistral.ai/v1',
  },
  dashscope: {
    label: '通义（阿里云百炼）',
    group: '云厂商',
    base: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  },
  volcengine: {
    label: '豆包（火山方舟）',
    group: '云厂商',
    base: 'https://ark.cn-beijing.volces.com/api/v3',
  },
  qianfan: {
    label: '百度千帆',
    group: '云厂商',
    base: 'https://qianfan.baidubce.com/v2',
  },
  hunyuan: {
    label: '腾讯混元',
    group: '云厂商',
    base: 'https://api.hunyuan.cloud.tencent.com/v1',
  },
  google: {
    label: 'Google Gemini',
    group: '云厂商',
    base: 'https://generativelanguage.googleapis.com/v1beta/openai',
  },
  nvidia: {
    label: 'NVIDIA NIM',
    group: '云厂商',
    base: 'https://integrate.api.nvidia.com/v1',
  },
  siliconflow: {
    label: '硅基流动',
    group: '其他',
    base: 'https://api.siliconflow.cn/v1',
  },
  openrouter: {
    label: 'OpenRouter',
    group: '其他',
    base: 'https://openrouter.ai/api/v1',
  },
  ollama: {
    label: 'Ollama（本地）',
    group: '其他',
    base: 'http://127.0.0.1:11434/v1',
  },
  tavily: {
    label: 'Tavily AI Search',
    group: '其他',
    base: '',
  },
  custom: { label: '自定义', group: '其他', base: '' },
};

export const PROVIDER_GROUP_ORDER = ['直连供应商', '云厂商', '其他'];

export const KNOWN_PROVIDER_KEYS = [
  'openai',
  'deepseek',
  'moonshot',
  'zhipu',
  'minimax',
  'stepfun',
  'xai',
  'groq',
  'mistral',
  'dashscope',
  'volcengine',
  'qianfan',
  'hunyuan',
  'google',
  'nvidia',
  'siliconflow',
  'openrouter',
  'ollama',
  'tavily',
  'custom',
];

export function normalizeProvider(provider: string): string {
  return String(provider || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
}

/**
 * 后端 /api/models 返回的是供应商展示名（如「硅基流动」），而模型中心
 * 内部使用稳定的 provider key（如 siliconflow）。先按 key 解析，失败后
 * 再按展示名反查，保证知识库信息栏与模型中心的品牌图标一致。
 */
export function resolveProviderKey(provider: string): string {
  const normalized = normalizeProvider(provider);
  if (PROVIDER_META[normalized]) return normalized;
  const byLabel = Object.entries(PROVIDER_META).find(
    ([, meta]) => normalizeProvider(meta.label) === normalized,
  );
  return byLabel?.[0] ?? normalized;
}

export function providerMeta(provider: string, fallbackLabel?: string) {
  const key = resolveProviderKey(provider);
  const found = PROVIDER_META[key];
  if (found) return { key, ...found };
  return {
    key,
    label: fallbackLabel || provider || '自定义',
    group: '其他',
    base: '',
  };
}

export function providerLabel(
  provider: string,
  fallbackLabel?: string,
): string {
  return providerMeta(provider, fallbackLabel).label;
}

export function purposeOfModel(
  model: string,
  explicit?: string | null,
): ModelPurpose {
  if (explicit) {
    const mapped = API_TYPE_TO_PURPOSE[explicit] || explicit;
    if (mapped in PURPOSE_LABEL) return mapped as ModelPurpose;
  }
  const name = String(model || '');
  if (/rerank|re-rank/i.test(name)) return 'rerank';
  if (/embed|bge-m3|text-embedding/i.test(name)) return 'embed';
  if (/tts|cosyvoice|text-to-speech|speech-synth/i.test(name)) return 'tts';
  if (/asr|paraformer|whisper|fun-asr|speech-to-text/i.test(name)) return 'asr';
  return 'chat';
}

export function formatCount(value: number): string {
  return String(Math.max(0, Math.round(value))).replace(
    /\B(?=(\d{3})+(?!\d))/g,
    ',',
  );
}

export function keyTail(keyMasked: string): string {
  const tail = String(keyMasked || '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(-4);
  return tail || '····';
}

export function keyMaskLabel(keyMasked: string): string {
  return `…${keyTail(keyMasked)}`;
}

export function formatDate(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.slice(0, 10);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function toISO(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseISO(value: string): Date {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, (month || 1) - 1, day || 1);
}

export function addDays(value: string, days: number): string {
  const date = parseISO(value);
  date.setDate(date.getDate() + days);
  return toISO(date);
}

export function todayISO(): string {
  return toISO(new Date());
}

export function dayCount(from: string, to: string): number {
  return (
    Math.round(
      (parseISO(to).getTime() - parseISO(from).getTime()) / 86_400_000,
    ) + 1
  );
}

export function dayLabel(value: string): string {
  const today = todayISO();
  if (value === today) return '今天';
  if (value === addDays(today, 1)) return '明天';
  if (value === addDays(today, -1)) return '昨天';
  const [, month, day] = value.split('-');
  return `${month}/${day}`;
}

export function shortDate(value: string): string {
  const [, month, day] = value.split('-');
  return `${month}-${day}`;
}
