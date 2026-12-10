import type { KeyItem } from '@/data/keys';
import type { ProvidersMap } from '@/data/providers';
import { normalizeProvider, type ModelPurpose } from './meta';
import type { SaveKeyValues } from './useModelCenter';

export interface Props {
  mode: 'create' | 'edit';
  initialKey: KeyItem | null;
  focusModel: string | null;
  providers: ProvidersMap;
  presetProvider?: string | null;
  presetBaseUrl?: string | null;
  takenModels: Array<{ provider: string; model: string; keyId: string }>;
  busy: boolean;
  onClose: () => void;
  onSwitchToCreate?: (provider: string, baseUrl: string) => void;
  onSubmit: (values: SaveKeyValues) => Promise<void>;
  onRenameKey?: (id: string, label: string) => Promise<void>;
  knownKeys?: Array<{ id: string; provider: string; label: string }>;
}

export interface ProviderOption {
  key: string;
  label: string;
  group: string;
  base: string;
}

export type TestStatus = 'idle' | 'testing' | 'ok' | 'fail';

export interface TestState {
  status: TestStatus;
  message: string;
}

export const ADVANCED_CAPS = [
  { key: 'tools', label: '工具调用', available: false, note: '运行时未接入' },
  { key: 'vision', label: '图片输入', available: false, note: '运行时未接入' },
  { key: 'reasoning', label: '思考模式', available: false, note: '运行时未接入' },
] as const;

export type AdvancedCap = (typeof ADVANCED_CAPS)[number]['key'];

export const INPUT_CONTEXT = ['128K', '256K', '512K', '1M'];
export const OUTPUT_CONTEXT = ['4K', '16K', '32K', '128K'];
export const DEFAULT_INPUT_CONTEXT = '128K';
export const DEFAULT_OUTPUT_CONTEXT = '16K';

export interface ParamDef {
  key: string;
  label: string;
  defaultValue: string;
  available?: boolean;
  note?: string;
}

export const PARAM_DEFS = {
  rpm: { key: 'rpm', label: 'RPM 上限', defaultValue: '600', available: false, note: '未接入限流器' },
  tpm: { key: 'tpm', label: 'TPM 上限', defaultValue: '200000', available: false, note: '未接入限流器' },
  timeout: { key: 'timeout', label: '超时', defaultValue: '60' },
  retry: { key: 'retry', label: '重试次数', defaultValue: '2' },
  temperature: { key: 'temperature', label: '温度', defaultValue: '0.7' },
  maxTokens: { key: 'max_tokens', label: '最大 Tokens', defaultValue: '2048' },
  batchSize: { key: 'batch_size', label: '批量大小', defaultValue: '64', available: false, note: '运行时未读取' },
  topN: { key: 'top_n', label: '返回条数', defaultValue: '5', available: false, note: '运行时未读取' },
  voice: { key: 'voice', label: '音色', defaultValue: 'alloy' },
  speed: { key: 'speed', label: '语速', defaultValue: '1.0' },
  language: { key: 'language', label: '语言', defaultValue: 'zh' },
} satisfies Record<string, ParamDef>;

export const PARAMS_BY_TYPE: Record<ModelPurpose, ParamDef[]> = {
  chat: [
    PARAM_DEFS.rpm,
    PARAM_DEFS.tpm,
    PARAM_DEFS.timeout,
    PARAM_DEFS.retry,
    PARAM_DEFS.temperature,
    PARAM_DEFS.maxTokens,
  ],
  embed: [
    PARAM_DEFS.rpm,
    PARAM_DEFS.tpm,
    PARAM_DEFS.timeout,
    PARAM_DEFS.retry,
    PARAM_DEFS.batchSize,
  ],
  rerank: [
    PARAM_DEFS.rpm,
    PARAM_DEFS.timeout,
    PARAM_DEFS.retry,
    PARAM_DEFS.topN,
  ],
  tts: [
    PARAM_DEFS.rpm,
    PARAM_DEFS.timeout,
    PARAM_DEFS.retry,
    PARAM_DEFS.voice,
    PARAM_DEFS.speed,
  ],
  asr: [
    PARAM_DEFS.rpm,
    PARAM_DEFS.timeout,
    PARAM_DEFS.retry,
    PARAM_DEFS.language,
  ],
};

export function defaultParams(type: ModelPurpose): Record<string, string> {
  return Object.fromEntries(
    PARAMS_BY_TYPE[type].map((param) => [param.key, param.defaultValue]),
  );
}

export interface ParamRule {
  min: number;
  max: number;
  integer: boolean;
}

export const PARAM_RULES: Record<string, ParamRule> = {
  rpm: { min: 1, max: 1_000_000, integer: true },
  tpm: { min: 1, max: 100_000_000, integer: true },
  timeout: { min: 1, max: 3600, integer: true },
  retry: { min: 0, max: 10, integer: true },
  temperature: { min: 0, max: 2, integer: false },
  max_tokens: { min: 1, max: 1_048_576, integer: true },
  batch_size: { min: 1, max: 8192, integer: true },
  top_n: { min: 1, max: 100, integer: true },
  speed: { min: 0.25, max: 4, integer: false },
};

export function validateParams(
  type: ModelPurpose,
  params: Record<string, string>,
): { key: string; message: string } | null {
  for (const def of PARAMS_BY_TYPE[type]) {
    if (def.available === false) continue;
    const raw = String(params[def.key] ?? '').trim();
    if (!raw) return { key: def.key, message: `请填写${def.label}` };
    const rule = PARAM_RULES[def.key];
    if (!rule) continue;
    const number = Number(raw);
    if (!Number.isFinite(number)) {
      return { key: def.key, message: `${def.label}需为数字` };
    }
    if (rule.integer && !Number.isInteger(number)) {
      return { key: def.key, message: `${def.label}需为整数` };
    }
    if (number < rule.min || number > rule.max) {
      return {
        key: def.key,
        message: `${def.label}需在 ${rule.min}–${rule.max} 之间`,
      };
    }
  }
  return null;
}

export function advancedConfigForModel(
  type: ModelPurpose,
  caps: AdvancedCap[],
  ctxIn: string,
  ctxOut: string,
  params: Record<string, string>,
  enabled: boolean,
) {
  const defs = PARAMS_BY_TYPE[type];
  return {
    caps: ADVANCED_CAPS.filter((cap) => caps.includes(cap.key)).map(
      (cap) => cap.key,
    ),
    context: { input: ctxIn, output: ctxOut },
    params: Object.fromEntries(
      defs.map((param) => [
        param.key,
        params[param.key] ?? param.defaultValue,
      ]),
    ),
    enabled,
  };
}


export function buildModelOptions({
  mode,
  selectedModel,
  modelSuggestions,
  takenModels,
  provider,
}: {
  mode: 'create' | 'edit';
  selectedModel: string;
  modelSuggestions: string[];
  takenModels: Array<{ provider: string; model: string; keyId: string }>;
  provider: string;
}): string[] {
  if (mode !== 'edit') return modelSuggestions;
  return Array.from(
    new Set([
      ...(selectedModel ? [selectedModel] : []),
      ...modelSuggestions.filter(
        (model) =>
          model !== selectedModel &&
          !takenModels.some(
            (item) =>
              normalizeProvider(item.provider) === normalizeProvider(provider) &&
              item.model === model,
          ),
      ),
    ]),
  );
}
