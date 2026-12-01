import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  createKey,
  deleteKey,
  getKeyUsage,
  isKeyUsable,
  listKeys,
  testKeyConnection,
  updateKey,
  type KeyItem,
} from '../../api/client/keys';
import { listModels } from '../../api/client/models';
import Logger from '../../utils/logger';

function maskKey(raw: string): string {
  if (raw.length <= 8) return raw.slice(0, 2) + '***';
  return raw.slice(0, 3) + '...' + raw.slice(-4);
}

// API 管理 Modal 的数据层：keys/usage/模型类型加载、CRUD、测试连接、
// 模型选择（localStorage 持久化）。UI 层只消费返回的状态与处理器。
export function useApiKeys() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [keys, setKeys] = useState<KeyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingKey, setEditingKey] = useState<KeyItem | null>(null);

  const [testingId, setTestingId] = useState<string | null>(null);
  const [selectedModel, setSelectedModel] = useState<string>(() => {
    try {
      return localStorage.getItem('ragbase-selected-model') || '';
    } catch {
      return '';
    }
  });
  const [usage, setUsage] = useState({
    today_requests: 0,
    today_tokens: 0,
    month_requests: 0,
    month_tokens: 0,
  });

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // 全局操作锁：不同 Key 的「保存/更新/测试」不能并发，避免重复提交与状态串台。
  // 用 ref 而非 state —— 判断是同步的，不需要触发 re-render。
  const busyRef = useRef(false);
  const [confirmDeleteIds, setConfirmDeleteIds] = useState<string[] | null>(
    null,
  );
  const [modelTypeMap, setModelTypeMap] = useState<Map<string, string>>(
    new Map(),
  );

  const loadKeys = async () => {
    try {
      setLoading(true);
      const serverKeys = await listKeys();
      setKeys(serverKeys);
    } catch (err) {
      Logger.warn('Failed to load API keys from server', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        setLoading(true);
        const serverKeys = await listKeys();
        if (!cancelled) setKeys(serverKeys);
      } catch (err) {
        Logger.warn('Failed to load API keys from server', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    getKeyUsage()
      .then((data) => {
        if (!cancelled) setUsage(data);
      })
      .catch((err) => Logger.warn('Failed to load key usage', err));
    return () => {
      cancelled = true;
    };
  }, [keys]);

  // 来自 /api/models 的模型类型映射 —— 用于模型标签页分组。失败时
  // 回退到 ModelSelector 自带的 'llm' 默认值；不会让弹窗崩溃。
  useEffect(() => {
    let cancelled = false;
    listModels()
      .then((infos) => {
        if (!cancelled) {
          setModelTypeMap(new Map(infos.map((i) => [i.id, i.type])));
        }
      })
      .catch((err) =>
        Logger.warn('Failed to load model types from server', err),
      );
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSaveKey = async (keyData: {
    provider: string;
    capabilities?: string[];
    label: string;
    apiKey: string;
    baseUrl: string;
    models: string[];
    model_types?: Record<string, string>;
  }) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setModalError(null);
    const maskedNew = maskKey(keyData.apiKey);
    const dup = keys.find(
      (k) => isKeyUsable(k) && k.key_masked === maskedNew,
    );
    if (dup) {
      setModalError(
        t('providerEdit.keyExists', { name: dup.label || dup.provider }),
      );
      busyRef.current = false;
      return;
    }
    setSaving(true);
    try {
      await createKey({
        provider: keyData.provider,
        capabilities: keyData.capabilities,
        label: keyData.label,
        api_key: keyData.apiKey,
        base_url: keyData.baseUrl || undefined,
        models: keyData.models,
        model_types: keyData.model_types,
        is_default: false,
      });
      await loadKeys();
      void queryClient.invalidateQueries({ queryKey: ['keys'] });
      setEditingKey(null);
    } catch (err: unknown) {
      // 保存失败写入 modalError（弹窗内可见）：写 setError 只会显示在
      // 列表页横幅，被弹窗遮住，用户误以为保存成功。
      const msg = err instanceof Error ? err.message : t('api.saveFailed');
      setModalError(msg);
      Logger.error('Failed to save API key', err);
    } finally {
      setSaving(false);
      busyRef.current = false;
    }
  };

  const handleUpdateKey = async (
    id: string,
    updates: {
      capabilities?: string[];
      label?: string;
      apiKey?: string;
      baseUrl?: string;
      models?: string[];
      model_types?: Record<string, string>;
      isActive?: boolean;
      isDefault?: boolean;
    },
  ): Promise<boolean> => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setError(null);
    try {
      await updateKey(id, {
        capabilities: updates.capabilities,
        label: updates.label,
        api_key: updates.apiKey,
        base_url: updates.baseUrl,
        models: updates.models,
        model_types: updates.model_types,
        is_active: updates.isActive,
        is_default: updates.isDefault,
      });
      await loadKeys();
      void queryClient.invalidateQueries({ queryKey: ['keys'] });
      return true;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : t('api.updateFailed');
      setError(msg);
      Logger.error('Failed to update API key', err);
      return false;
    } finally {
      busyRef.current = false;
    }
  };

  const handleDeleteKey = (id: string) => {
    setConfirmDeleteIds([id]);
  };

  const handleBatchDelete = (ids: string[]) => {
    setConfirmDeleteIds(ids);
  };

  const confirmDeleteAction = async () => {
    if (!confirmDeleteIds || confirmDeleteIds.length === 0) return;
    setError(null);
    try {
      await Promise.all(confirmDeleteIds.map((id) => deleteKey(id)));
      await loadKeys();
      void queryClient.invalidateQueries({ queryKey: ['keys'] });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : t('api.deleteFailed');
      setError(msg);
      Logger.error('Failed to delete API key', err);
    }
    setConfirmDeleteIds(null);
  };

  const handleTestConnection = async (key: KeyItem) => {
    if (busyRef.current) return;
    busyRef.current = true;
    if (!isKeyUsable(key)) {
      busyRef.current = false;
      setNotice(null);
      setError(t('api.keyDecryptFailedHint'));
      return;
    }
    setTestingId(key.id);
    setError(null);
    try {
      const result = await testKeyConnection(key.id);
      if (result.success) {
        setNotice(t('api.testSuccess'));
      } else {
        setNotice(null);
        setError(t('api.testFail') + ': ' + result.message);
      }
    } catch {
      setNotice(null);
      setError(t('api.testError'));
    } finally {
      setTestingId(null);
      busyRef.current = false;
    }
  };

  const showAddForm = () => {
    setEditingKey({
      id: '',
      provider: 'openai',
      capabilities: [],
      label: '',
      key_masked: '',
      base_url: '',
      models: [],
      is_active: true,
      is_default: !keys.some((k) => isKeyUsable(k)),
      status: 'ok',
      decryption_error: false,
      last_used_at: null,
      created_at: null,
    });
  };

  const handleModelSelect = (model: string) => {
    setSelectedModel(model);
    localStorage.setItem('ragbase-selected-model', model);
    window.dispatchEvent(new Event('ragbase-model-changed'));
  };

  const allModels = keys
    .filter((k) => isKeyUsable(k))
    .flatMap((k) =>
      k.models.map((m) => ({
        model: m,
        keyId: k.id,
        type: modelTypeMap.get(m) ?? 'llm',
      })),
    );

  return {
    keys,
    loading,
    error,
    notice,
    modalError,
    saving,
    editingKey,
    testingId,
    selectedModel,
    usage,
    allModels,
    confirmDeleteIds,
    setEditingKey,
    setModalError,
    setError,
    setNotice,
    setConfirmDeleteIds,
    showAddForm,
    handleUpdateKey,
    handleSaveKey,
    handleDeleteKey,
    handleBatchDelete,
    handleTestConnection,
    confirmDeleteAction,
    handleModelSelect,
  };
}
