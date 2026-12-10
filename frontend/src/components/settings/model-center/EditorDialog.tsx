import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import {
  fetchModelsFromKey,
  fetchModelsFromProvider,
  testKeyConnection,
} from '@/data/keys';
import {
  KNOWN_PROVIDER_KEYS,
  PROVIDER_GROUP_ORDER,
  keyTail,
  normalizeProvider,
  providerMeta,
  purposeOfModel,
  type ModelPurpose,
} from './meta';
import { useEditorScrollbar } from './use_editor_scrollbar';
import EditorDialogView from './EditorDialogView';
import type { EditorDialogViewProps } from './editor_dialog_view_types';

import {
  ADVANCED_CAPS,
  DEFAULT_INPUT_CONTEXT,
  DEFAULT_OUTPUT_CONTEXT,
  PARAMS_BY_TYPE,
  advancedConfigForModel,
  buildModelOptions,
  defaultParams,
  validateParams,
  type AdvancedCap,
  type Props,
  type ProviderOption,
  type TestState,
} from './editor_dialog_config';
export default function EditorDialog({
  mode,
  initialKey,
  focusModel,
  providers,
  presetProvider,
  presetBaseUrl,
  takenModels,
  busy,
  onClose,
  onSwitchToCreate,
  onSubmit,
  onRenameKey,
  knownKeys,
}: Props) {
  const [provider, setProvider] = useState('deepseek');
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [models, setModels] = useState<string[]>([]);
  const [selectedModel, setSelectedModel] = useState('');
  const [modelSuggestions, setModelSuggestions] = useState<string[]>([]);
  const [fetchedTypes, setFetchedTypes] = useState<Record<string, string>>({});
  const [modelSelectOpen, setModelSelectOpen] = useState(false);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [modelFetchError, setModelFetchError] = useState('');
  const [type, setType] = useState<ModelPurpose>('chat');
  const [caps, setCaps] = useState<AdvancedCap[]>(['tools']);
  const [ctxIn, setCtxIn] = useState(DEFAULT_INPUT_CONTEXT);
  const [ctxOut, setCtxOut] = useState(DEFAULT_OUTPUT_CONTEXT);
  const [params, setParams] = useState<Record<string, string>>(() =>
    defaultParams('chat'),
  );
  const [showParams, setShowParams] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [providerOpen, setProviderOpen] = useState(false);
  const [providerQuery, setProviderQuery] = useState('');
  const [formError, setFormError] = useState('');
  const [paramError, setParamError] = useState('');
  const [test, setTest] = useState<TestState>({
    status: 'idle',
    message: '',
  });
  // 密钥级连通测试：不依赖模型，单独验证凭证本身（编辑已保存的密钥时可用）。
  const [keyTest, setKeyTest] = useState<TestState>({
    status: 'idle',
    message: '',
  });
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [renameNotice, setRenameNotice] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);
  const providerRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const railRef = useRef<HTMLDivElement>(null);

  const {
    scrollbar,
    startThumbDrag,
    moveThumbDrag,
    endThumbDrag,
    jumpToTrackPoint,
  } = useEditorScrollbar(formRef, railRef);
  const keyRef = useRef<HTMLInputElement>(null);
  const modelFetchSeq = useRef(0);
  // 视图层改地址 / Key / 供应商时需要作废「拉取模型列表」的进行中请求。
  // ref 留在本组件，对外只暴露这个回调，避免子组件直接写 props.current。
  const onBumpModelFetchSeq = useCallback(() => {
    modelFetchSeq.current += 1;
  }, []);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    previousFocus.current = document.activeElement as HTMLElement | null;
  return () => previousFocus.current?.focus?.();
  }, []);



  useEffect(() => {
    if (mode === 'edit' && initialKey) {
      const meta = providerMeta(initialKey.provider);
      const nextType = purposeOfModel(
        focusModel || initialKey.models[0] || '',
        focusModel ? initialKey.model_types?.[focusModel] : null,
      );
      const referenceModel = focusModel || initialKey.models[0] || '';
      const advanced = referenceModel
        ? initialKey.advanced_config?.[referenceModel]
        : undefined;
      setProvider(initialKey.provider);
      setApiKey('');
      setBaseUrl(initialKey.base_url || meta.base);
      setModels(initialKey.models);
      setSelectedModel(referenceModel);
      setType(nextType);
      setCaps(
        (advanced?.caps?.filter((cap): cap is AdvancedCap =>
          ADVANCED_CAPS.some((item) => item.key === cap),
        ) || ['tools']) as AdvancedCap[],
      );
      setCtxIn(advanced?.context?.input || DEFAULT_INPUT_CONTEXT);
      setCtxOut(advanced?.context?.output || DEFAULT_OUTPUT_CONTEXT);
      setParams({ ...defaultParams(nextType), ...(advanced?.params || {}) });
      setShowParams(false);
    } else {
      const nextProvider = presetProvider || 'deepseek';
      const meta = providerMeta(nextProvider);
      setProvider(nextProvider);
      setApiKey('');
      setBaseUrl(presetBaseUrl ?? meta.base);
      setModels([]);
      setSelectedModel('');
      setType('chat');
      setCaps([]);
      setCtxIn(DEFAULT_INPUT_CONTEXT);
      setCtxOut(DEFAULT_OUTPUT_CONTEXT);
      setParams(defaultParams('chat'));
      setShowParams(false);
    }
    setModelSuggestions([]);
    setModelSelectOpen(false);
    setFetchingModels(false);
    setModelFetchError('');
    modelFetchSeq.current += 1;
    setFormError('');
    setTest({ status: 'idle', message: '' });
    setKeyTest({ status: 'idle', message: '' });
    setProviderOpen(false);
    window.setTimeout(() => keyRef.current?.focus(), 0);
  }, [focusModel, initialKey, mode, presetBaseUrl, presetProvider]);

  useEffect(() => {
    if (!providerOpen) return;
    const onDown = (event: MouseEvent) => {
      if (!providerRef.current?.contains(event.target as Node)) {
        setProviderOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [providerOpen]);

  const providerOptions = useMemo<ProviderOption[]>(() => {
    const known = new Set(KNOWN_PROVIDER_KEYS);
    const options: ProviderOption[] = KNOWN_PROVIDER_KEYS.map((key) => {
      const meta = providerMeta(key);
      const info = providers[key];
      return {
        key,
        label: info?.name || meta.label,
        group: meta.group,
        base: info?.base_url || meta.base,
      };
    });
    Object.entries(providers).forEach(([key, info]) => {
      const normalized = normalizeProvider(key);
      if (known.has(normalized)) return;
      options.push({
        key: normalized,
        label: info.name || key,
        group: '其他',
        base: info.base_url || '',
      });
    });
    return options.sort(
      (a, b) =>
        PROVIDER_GROUP_ORDER.indexOf(a.group) -
          PROVIDER_GROUP_ORDER.indexOf(b.group) ||
        a.label.localeCompare(b.label),
    );
  }, [providers]);

  const selectedProvider =
    providerOptions.find(
      (option) => option.key === normalizeProvider(provider),
    ) || providerMeta(provider);

  const filteredProviders = useMemo(() => {
    const query = providerQuery.trim().toLowerCase();
    if (!query) return providerOptions;
    return providerOptions.filter((option) =>
      option.label.toLowerCase().includes(query),
    );
  }, [providerOptions, providerQuery]);

  const providerGroups = useMemo(() => {
    const result: Array<{ name: string; options: ProviderOption[] }> = [];
    filteredProviders.forEach((option) => {
      let group = result.find((item) => item.name === option.group);
      if (!group) {
        group = { name: option.group, options: [] };
        result.push(group);
      }
      group.options.push(option);
    });
    return result;
  }, [filteredProviders]);

  const applyFetchedModels = (
    items: string[],
    types?: Record<string, string>,
  ) => {
    const fetched = Array.from(new Set(items.filter(Boolean))).sort((a, b) =>
      a.localeCompare(b),
    );
    setModelSuggestions(fetched);
    setFetchedTypes(types || {});
    return fetched;
  };

  const failModels = (message: string) => {
    setModelFetchError(message);
    setModelSelectOpen(false);
  };

  const loadModels = async () => {
    if (fetchingModels) return;
    const seq = modelFetchSeq.current + 1;
    modelFetchSeq.current = seq;
    const trimmed = apiKey.trim();
    setModelFetchError('');
    setFetchingModels(true);

    try {
      let result: {
        success: boolean;
        models: string[];
        types?: Record<string, string>;
        message?: string;
      };

      if (mode === 'edit' && !trimmed) {
        if (!initialKey) {
          failModels('请先填写 API Key');
          return;
        }
        result = await fetchModelsFromKey(initialKey.id);
      } else {
        if (trimmed.length < 8) {
          failModels('请先填写完整 API Key');
          return;
        }
        result = await fetchModelsFromProvider({
          provider: normalizeProvider(provider),
          api_key: trimmed,
          base_url: baseUrl.trim() || undefined,
        });
      }

      if (seq !== modelFetchSeq.current) return;
      if (!result.success) {
        failModels(result.message || '获取模型列表失败，请检查密钥与接口地址');
        return;
      }
      applyFetchedModels(result.models || [], result.types);
    } catch {
      if (seq === modelFetchSeq.current) {
        failModels('获取模型列表失败，请检查密钥与接口地址');
      }
    } finally {
      if (seq === modelFetchSeq.current) setFetchingModels(false);
    }
  };

  const runTest = async () => {
    if (test.status === 'testing') return;
    const trimmed = apiKey.trim();
    setModelFetchError('');

    if (mode === 'edit' && !trimmed) {
      if (!initialKey) return;
      setTest({ status: 'testing', message: '正在验证已保存的密钥…' });
      try {
        const result = await testKeyConnection(
          initialKey.id,
          selectedModel || models[0],
        );
        const latency =
          typeof result.latency_ms === 'number'
            ? ` · ${result.latency_ms}ms`
            : '';
        setTest({
          status: result.success ? 'ok' : 'fail',
          message: `${result.message || (result.success ? '连接成功' : '连接失败')}${latency}`,
        });
      } catch {
        setTest({ status: 'fail', message: '连接失败，请稍后重试' });
      }
      return;
    }

    if (trimmed.length < 8) {
      setTest({ status: 'fail', message: '请先填入完整 API Key' });
      keyRef.current?.focus();
      return;
    }

    setTest({ status: 'testing', message: '正在测试连接…' });
    try {
      const result = await fetchModelsFromProvider({
        provider: normalizeProvider(provider),
        api_key: trimmed,
        base_url: baseUrl.trim() || undefined,
      });
      setTest({
        status: result.success ? 'ok' : 'fail',
        message: result.success
          ? '连接成功'
          : result.message || '连接失败，请检查密钥与接口地址',
      });
    } catch {
      setTest({ status: 'fail', message: '连接失败，请检查密钥与接口地址' });
    }
  };

  /**
   * 只验证密钥本身（不传 model）：用于凭证轮换后确认 Key 仍然有效，
   * 或在怀疑某个模型被供应商下线时把「凭证坏」和「模型坏」区分开。
   */
  const runKeyTest = async () => {
    if (!initialKey || keyTest.status === 'testing') return;
    setModelFetchError('');
    setKeyTest({ status: 'testing', message: '正在验证密钥…' });
    try {
      const result = await testKeyConnection(initialKey.id);
      const latency =
        typeof result.latency_ms === 'number' ? ` · ${result.latency_ms}ms` : '';
      setKeyTest({
        status: result.success ? 'ok' : 'fail',
        message: `${result.message || (result.success ? '密钥可用' : '密钥不可用')}${latency}`,
      });
    } catch {
      setKeyTest({ status: 'fail', message: '密钥验证失败，请稍后重试' });
    }
  };

  const changeType = (next: ModelPurpose) => {
    setType(next);
    setParams((current) => ({ ...defaultParams(next), ...current }));
  };

  const toggleCap = (cap: AdvancedCap) => {
    const def = ADVANCED_CAPS.find((item) => item.key === cap);
    if (def?.available === false) return;
    setCaps((current) =>
      current.includes(cap)
        ? current.filter((item) => item !== cap)
        : [...current, cap],
    );
  };

  const resetAdvancedForModel = (model: string) => {
    const nextType = purposeOfModel(model, initialKey?.model_types?.[model]);
    const advanced = initialKey?.advanced_config?.[model];
    setType(nextType);
    setCaps(
      (advanced?.caps?.filter((cap): cap is AdvancedCap =>
        ADVANCED_CAPS.some((item) => item.key === cap),
      ) || ['tools']) as AdvancedCap[],
    );
    setCtxIn(advanced?.context?.input || DEFAULT_INPUT_CONTEXT);
    setCtxOut(advanced?.context?.output || DEFAULT_OUTPUT_CONTEXT);
    setParams({ ...defaultParams(nextType), ...(advanced?.params || {}) });
    setShowParams(false);
  };

  const selectEditModel = (nextModel: string) => {
    if (!nextModel || nextModel === selectedModel) return;
    const index = models.indexOf(selectedModel);
    const nextModels =
      index === -1
        ? models.includes(nextModel)
          ? models
          : [...models, nextModel]
        : [...models.slice(0, index), nextModel, ...models.slice(index + 1)];
    setModels(Array.from(new Set(nextModels)));
    setSelectedModel(nextModel);
    resetAdvancedForModel(nextModel);
  };

  const submit = async () => {
    if (busy) return;
    setFormError('');
    setParamError('');
    if (mode === 'create' && !apiKey.trim()) {
      setFormError('请填写 API Key');
      return;
    }
    if (!models.length) {
      setFormError('至少添加一个模型');
      return;
    }
    if (mode === 'edit' && !selectedModel) {
      setFormError('请选择一个模型');
      return;
    }
    const paramIssue = validateParams(type, params);
    if (paramIssue) {
      setFormError(paramIssue.message);
      setParamError(paramIssue.key);
      setShowParams(true);
      requestAnimationFrame(() => {
        formRef.current
          ?.querySelector<HTMLInputElement>(
            `input[aria-label="${PARAMS_BY_TYPE[type].find((item) => item.key === paramIssue.key)?.label ?? ''}"]`,
          )
          ?.focus();
      });
      return;
    }
    const targetModel = mode === 'edit' ? selectedModel : models[0] || null;
    const enabled =
      mode === 'edit'
        ? initialKey?.advanced_config?.[targetModel || '']?.enabled !== false
        : true;
    const editedAdvanced = advancedConfigForModel(
      type,
      caps,
      ctxIn,
      ctxOut,
      params,
      enabled,
    );
    const advancedConfig = Object.fromEntries(
      models.map((model) => {
        const preserved =
          mode === 'edit' && model !== targetModel
            ? initialKey?.advanced_config?.[model]
            : null;
        if (preserved) return [model, preserved];
        if (model === targetModel) return [model, editedAdvanced];
        return [model, { ...editedAdvanced, enabled: true }];
      }),
    );
    try {
      await onSubmit({
        provider,
        apiKey,
        baseUrl,
        models,
        targetModel,
        type,
        fetchedTypes,
        advancedConfig,
      });
      onClose();
    } catch (error) {
      const message =
        error instanceof Error && error.message ? error.message : '';
      setFormError(
        /network error|failed to fetch|load failed|timeout/i.test(message)
          ? '网络连接失败，请检查网络后重试'
          : message || '保存失败，请检查后重试',
      );
    }
  };

  const handleCardKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const card = cardRef.current;
    if (!card) return;
    const items = Array.from(
      card.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((element) => element.getClientRects().length > 0);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const startRename = () => {
    setRenameValue(initialKey?.label?.trim() || '');
    setRenameNotice('');
    setRenaming(true);
  };

  const cancelRename = () => {
    setRenaming(false);
    setRenameNotice('');
  };

  const commitRename = async () => {
    const name = renameValue.trim();
    if (!name) {
      setRenameNotice('请输入密钥名称');
      return;
    }
    if (name.length > 64) {
      setRenameNotice('名称不能超过 64 个字符');
      return;
    }
    if (!initialKey || !onRenameKey) return;
    setRenameBusy(true);
    try {
      await onRenameKey(initialKey.id, name);
      setRenaming(false);
      setRenameNotice('');
    } catch (error) {
      setRenameNotice(
        error instanceof Error && error.message
          ? error.message
          : '重命名失败，请重试',
      );
    } finally {
      setRenameBusy(false);
    }
  };

  const renameDuplicate = Boolean(
    renaming &&
      initialKey &&
      renameValue.trim() &&
      knownKeys?.some(
        (key) =>
          key.id !== initialKey.id &&
          normalizeProvider(key.provider) ===
            normalizeProvider(initialKey.provider) &&
          key.label.trim().toLowerCase() === renameValue.trim().toLowerCase(),
      ),
  );

  const modelOptions = buildModelOptions({
    mode,
    selectedModel,
    modelSuggestions,
    takenModels,
    provider,
  });
  const selectedModels =
    mode === 'edit' ? (selectedModel ? [selectedModel] : []) : models;
  const savedKeyTail = keyTail(initialKey?.key_masked || '');
  const savedKeyLabel = initialKey?.label?.trim() || '未命名密钥';
  const savedKeyHint = `${savedKeyLabel}${
    savedKeyTail === '····' ? '' : ` ····${savedKeyTail}`
  }`;

  const view: EditorDialogViewProps = {
    mode, initialKey, focusModel, providers, presetProvider, presetBaseUrl, takenModels, busy,
    onClose, onSwitchToCreate, onSubmit, provider, setProvider, apiKey, setApiKey, baseUrl,
    setBaseUrl, models, setModels, selectedModel, setSelectedModel, modelSuggestions, setModelSuggestions, modelSelectOpen,
    setModelSelectOpen, fetchingModels, setFetchingModels, modelFetchError, setModelFetchError, type, caps,
    ctxIn, setCtxIn, ctxOut, setCtxOut, params, setParams, showParams, setShowParams,
    scrollbar, showKey, setShowKey, providerOpen, setProviderOpen, providerQuery, setProviderQuery, formError,
    setFormError, paramError, setParamError, test, setTest, providerRef, cardRef, formRef,
    railRef, keyRef, onBumpModelFetchSeq, selectedProvider, filteredProviders, providerGroups, savedKeyHint, savedKeyTail, savedKeyLabel,
    renaming, renameValue, renameNotice, renameDuplicate, renameBusy, startRename, cancelRename, commitRename, setRenameValue,
    selectedModels, modelOptions, loadModels, runTest, keyTest, runKeyTest, changeType, toggleCap, selectEditModel, submit,
    handleCardKeyDown, startThumbDrag, moveThumbDrag, endThumbDrag, jumpToTrackPoint,
  };

  return <EditorDialogView view={view} />;
}
