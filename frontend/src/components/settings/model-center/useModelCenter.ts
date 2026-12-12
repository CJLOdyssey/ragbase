import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  createKey,
  deleteKey,
  listKeys,
  setModelEnabled,
  testKeyConnection,
  updateKey,
  type AdvancedConfigMap,
  type KeyItem,
} from '@/data/keys';
import {
  listProviders,
  type ProvidersMap,
} from '@/data/providers';
import {
  keyTail,
  modelTypeForApi,
  normalizeProvider,
  providerLabel,
  purposeForApiType,
  purposeOfModel,
  type ModelPurpose,
} from './meta';

export interface ModelRow {
  id: string;
  keyId: string;
  provider: string;
  providerLabel: string;
  model: string;
  purpose: ModelPurpose;
  enabled: boolean;
  /** 所属密钥的展示名：模型行本身不带密钥语义，靠这一列建立归属。 */
  keyLabel: string;
  /** 密钥尾号，用于同供应商多把钥匙时区分；解密失败时为空。 */
  keyTail: string;
  /** 该密钥下挂的模型总数，用于删除前的影响提示。 */
  keyModelCount: number;
}

export interface SaveKeyValues {
  provider: string;
  apiKey: string;
  baseUrl: string;
  /** 新建时给这条密钥起的展示名；留空则由服务端按供应商派生。 */
  keyLabel?: string;
  models: string[];
  targetModel: string | null;
  type: ModelPurpose;
  fetchedTypes?: Record<string, string>;
  advancedConfig?: AdvancedConfigMap;
}

export type ToastKind = 'ok' | 'error';
export interface ToastState {
  kind: ToastKind;
  message: string;
}

export default function useModelCenter() {
  const [keys, setKeys] = useState<KeyItem[]>([]);
  const [providers, setProviders] = useState<ProvidersMap>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [statusBusyId, setStatusBusyId] = useState<string | null>(null);
  /** 凭据抽屉里的行级忙碌/测试态：与模型行的 busy 分开，互不干扰。 */
  const [keyBusyId, setKeyBusyId] = useState<string | null>(null);
  const [keyTestingId, setKeyTestingId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  /** 纯取数：不碰任何 state，供「挂载时自动加载」与「手动刷新」共用。 */
  const loadFromServer = useCallback(async () => {
    const [nextKeys, nextProviders] = await Promise.all([
      listKeys(),
      listProviders(),
    ]);
    return { nextKeys, nextProviders };
  }, []);

  const refresh = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!options?.silent) {
        setLoading(true);
        setLoadError(false);
      }
      try {
        const { nextKeys, nextProviders } = await loadFromServer();
        setKeys(nextKeys);
        setProviders(nextProviders);
      } catch {
        setLoadError(true);
      } finally {
        setLoading(false);
      }
    },
    [loadFromServer],
  );

  // 挂载时自动加载。
  // 不能在 effect 里同步调用 refresh()：它内部会 setState，触发级联渲染
  // （react-hooks/set-state-in-effect）。这里只调用纯取数函数，状态更新全部
  // 落在 await 之后，并用 alive 标记避免卸载后回写 —— 顺带修掉了一直存在的
  // 「切页后仍 setState」的告警来源。
  useEffect(() => {
    let alive = true;
    loadFromServer()
      .then(({ nextKeys, nextProviders }) => {
        if (!alive) return;
        setKeys(nextKeys);
        setProviders(nextProviders);
      })
      .catch(() => {
        if (alive) setLoadError(true);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [loadFromServer]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const rows = useMemo<ModelRow[]>(
    () =>
      keys.flatMap((key) => {
        const label = key.label?.trim() || '未命名密钥';
        const tail = keyTail(key.key_masked);
        return key.models.map((model) => {
          const provider = normalizeProvider(key.provider);
          const providerInfo =
            providers[provider] || providers[key.provider] || null;
          return {
            id: `${key.id}:${model}`,
            keyId: key.id,
            provider: key.provider,
            providerLabel: providerLabel(
              key.provider,
              providerInfo?.name || key.provider,
            ),
            model,
            purpose: purposeOfModel(model, key.model_types?.[model]),
            enabled: key.advanced_config?.[model]?.enabled !== false,
            keyLabel: label,
            keyTail: tail === '····' ? '' : tail,
            keyModelCount: key.models.length,
          };
        });
      }),
    [keys, providers],
  );

  const notify = useCallback((kind: ToastKind, message: string) => {
    setToast({ kind, message });
  }, []);

  const save = useCallback(
    async (values: SaveKeyValues, editing: KeyItem | null) => {
      const models = Array.from(
        new Set(values.models.map((model) => model.trim()).filter(Boolean)),
      );
      if (!models.length) throw new Error('至少填写一个模型名称');
      const provider = editing ? editing.provider : values.provider;
      if (!provider) throw new Error('请选择供应商');
      if (!editing && !values.apiKey.trim()) throw new Error('请填写 API Key');

      const providerKey = normalizeProvider(provider);
      const duplicates = models.filter((model) =>
        rows.some(
          (row) =>
            row.keyId !== editing?.id &&
            normalizeProvider(row.provider) === providerKey &&
            row.model === model,
        ),
      );
      if (duplicates.length) {
        throw new Error(
          `该供应商下模型「${duplicates.join('、')}」已存在，请编辑现有模型或更换供应商`,
        );
      }

      const modelTypes: Record<string, string> = {};
      const apiType = modelTypeForApi(values.type);
      models.forEach((model) => {
        const fetchedPurpose = purposeForApiType(values.fetchedTypes?.[model]);
        const resolvedType = fetchedPurpose
          ? modelTypeForApi(fetchedPurpose)
          : apiType;
        if (!editing) {
          modelTypes[model] = resolvedType;
        } else if (model === values.targetModel) {
          modelTypes[model] = resolvedType;
        } else {
          modelTypes[model] =
            editing.model_types?.[model] ||
            modelTypeForApi(purposeOfModel(model));
        }
      });

      setBusy(true);
      try {
        if (editing) {
          await updateKey(editing.id, {
            api_key: values.apiKey.trim() || undefined,
            base_url: values.baseUrl.trim(),
            models,
            model_types: modelTypes,
            advanced_config: values.advancedConfig,
          });
          notify('ok', '模型已更新');
        } else {
          const namedLabel = values.keyLabel?.trim();
          await createKey({
            provider,
            // 没填名称时不要带 label 键：交给服务端按供应商派生，也免得覆盖成空串。
            ...(namedLabel ? { label: namedLabel } : {}),
            api_key: values.apiKey.trim(),
            base_url: values.baseUrl.trim() || undefined,
            models,
            model_types: modelTypes,
            advanced_config: values.advancedConfig,
          });
          notify('ok', '模型已添加');
        }
        await refresh();
      } finally {
        setBusy(false);
      }
    },
    [notify, refresh, rows],
  );

  const renameKey = useCallback(
    async (id: string, label: string) => {
      const name = label.trim();
      if (!name) throw new Error('请输入密钥名称');
      if (name.length > 64) throw new Error('密钥名称不能超过 64 个字符');
      setBusy(true);
      try {
        await updateKey(id, { label: name });
        notify('ok', '密钥已重命名');
        await refresh();
      } finally {
        setBusy(false);
      }
    },
    [notify, refresh],
  );

  const removeModel = useCallback(
    async (key: KeyItem, model: string) => {
      setBusy(true);
      try {
        const models = key.models.filter((item) => item !== model);
        if (!models.length) {
          await deleteKey(key.id);
        } else {
          const modelTypes = { ...(key.model_types || {}) };
          delete modelTypes[model];
          const advancedConfig = key.advanced_config
            ? { ...key.advanced_config }
            : undefined;
          if (advancedConfig) delete advancedConfig[model];
          await updateKey(key.id, {
            models,
            model_types: modelTypes,
            ...(advancedConfig ? { advanced_config: advancedConfig } : {}),
          });
        }
        await refresh();
        notify('ok', `已删除 ${model}`);
      } catch {
        notify('error', '删除模型失败');
      } finally {
        setBusy(false);
      }
    },
    [notify, refresh],
  );

  const toggleEnabled = useCallback(
    async (row: ModelRow) => {
      const nextEnabled = !row.enabled;
      setStatusBusyId(row.id);
      try {
        const result = await setModelEnabled(
          row.keyId,
          row.model,
          nextEnabled,
        );
        setKeys((current) =>
          current.map((key) =>
            key.id === row.keyId
              ? { ...key, advanced_config: result.advanced_config }
              : key,
          ),
        );
        notify(
          'ok',
          `${row.model} 已${nextEnabled ? '启用' : '禁用'}`,
        );
      } catch {
        notify('error', '状态切换失败，请稍后重试');
      } finally {
        setStatusBusyId(null);
      }
    },
    [notify],
  );

  const test = useCallback(
    async (key: KeyItem, model: string) => {
      setTestingId(`${key.id}:${model}`);
      try {
        const result = await testKeyConnection(key.id, model);
        const latency =
          typeof result.latency_ms === 'number'
            ? ` · ${result.latency_ms}ms`
            : '';
        notify(
          result.success ? 'ok' : 'error',
          result.success
            ? `连接成功${latency}`
            : result.message || '连接失败',
        );
      } catch {
        notify('error', '连接测试失败');
      } finally {
        setTestingId(null);
      }
    },
    [notify],
  );

  /** 密钥级启用/禁用：只切 is_active，不动模型清单与凭证本身。 */
  const toggleKeyActive = useCallback(
    async (key: KeyItem, nextActive: boolean) => {
      const name = key.label?.trim() || '未命名密钥';
      setKeyBusyId(key.id);
      try {
        await updateKey(key.id, { is_active: nextActive });
        notify(
          'ok',
          `密钥「${name}」已${nextActive ? '启用' : '禁用'}${
            nextActive ? '' : '，关联模型将无法调用'
          }`,
        );
        await refresh();
      } catch {
        notify('error', '密钥状态切换失败，请稍后重试');
      } finally {
        setKeyBusyId(null);
      }
    },
    [notify, refresh],
  );

  /** 删除整把密钥：模型行删除走 removeModel，这里是凭据维度的显式删除。 */
  const removeKey = useCallback(
    async (key: KeyItem) => {
      const name = key.label?.trim() || '未命名密钥';
      setKeyBusyId(key.id);
      try {
        await deleteKey(key.id);
        notify('ok', `密钥「${name}」已删除`);
        await refresh();
      } catch {
        notify('error', '删除密钥失败');
      } finally {
        setKeyBusyId(null);
      }
    },
    [notify, refresh],
  );

  /** 只测凭证连通性，不绑定任何模型。 */
  const testKey = useCallback(
    async (key: KeyItem) => {
      const name = key.label?.trim() || '未命名密钥';
      setKeyTestingId(key.id);
      try {
        const result = await testKeyConnection(key.id);
        const latency =
          typeof result.latency_ms === 'number'
            ? ` · ${result.latency_ms}ms`
            : '';
        notify(
          result.success ? 'ok' : 'error',
          result.success
            ? `密钥「${name}」连接成功${latency}`
            : result.message || `密钥「${name}」连接失败`,
        );
      } catch {
        notify('error', '连接测试失败');
      } finally {
        setKeyTestingId(null);
      }
    },
    [notify],
  );

  return {
    keys,
    providers,
    rows,
    loading,
    loadError,
    busy,
    testingId,
    statusBusyId,
    keyBusyId,
    keyTestingId,
    toast,
    refresh,
    save,
    renameKey,
    removeModel,
    toggleEnabled,
    test,
    toggleKeyActive,
    removeKey,
    testKey,
  };
}
