import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  updateKbParserConfig,
  type KbParserConfig,
} from '@/data/knowledge_bases';
import {
  deleteKnowledgeItem,
  getIndexProgressBatch,
  getKnowledgeItem,
  indexKnowledgeItem,
  previewKnowledgeItemParse,
  uploadKnowledgeItem,
} from '@/data/knowledge_items';
import { useToast } from '../../../utils/useToast';
import {
  formatFileSize,
  resolveMime,
  validateWizardFile,
  WIZARD_MAX_FILES,
} from '../knowledge_item_formats';
import {
  DEFAULT_WIZARD_CONFIG,
  toWizardConfig,
  type WizardFileEntry,
  type WizardParserConfig,
  type WizardStep,
} from './import_wizard_types';
import {
  clearImportWizardState,
  loadImportWizardState,
  saveImportWizardState,
} from './import_session_storage';

const INDEX_POLL_MS = 2000;
const PREVIEW_LIMIT = 10;

function errorMessage(err: unknown, fallback: string): string {
  const anyErr = err as {
    response?: { data?: { detail?: string | { error?: { message?: string } } } };
    message?: string;
  };
  const detail = anyErr?.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  const nested = detail?.error?.message;
  if (typeof nested === 'string' && nested) return nested;
  return anyErr?.message || fallback;
}

function newUid(): string {
  return `f_${Math.random().toString(36).slice(2, 10)}`;
}

export interface UseImportWizardOptions {
  kbId: string;
  initialConfig?: KbParserConfig | null;
  onClose: () => void;
  /** 全部索引跑完后点「完成」：由页面刷新列表并关闭向导。 */
  onFinished: () => void;
  /** 页面模式下开启断点续填（sessionStorage）；弹窗/测试默认关闭。 */
  persist?: boolean;
}

/**
 * 导入向导的状态机：选择文件 → 参数设置 → 数据预览 → 确认上传。
 *
 * 分三段副作用，都收敛在这里，步骤组件保持纯展示：
 * 1. 选完文件即上传并归属当前知识库（不索引）；
 * 2. 参数设置保存到知识库 parser_config（库级单一事实源）；
 * 3. 确认后逐文件触发索引，并轮询批量进度。
 */
export function useImportWizard({
  kbId,
  initialConfig,
  onClose,
  onFinished,
  persist = false,
}: UseImportWizardOptions) {
  const { t } = useTranslation();
  const { toast } = useToast();

  // 断点续填只在首次挂载读一次：后续步骤变化都写回，不反向覆盖用户操作。
  const restored = useMemo(
    () => (persist ? loadImportWizardState(kbId) : null),
    [persist, kbId],
  );

  const [step, setStep] = useState<WizardStep>(() => {
    if (!restored) return 1;
    // 没有可续填的文件时，停在第 1 步比停在空白的第 3 步更合理。
    return restored.entries.length > 0 ? restored.step : 1;
  });
  const [entries, setEntries] = useState<WizardFileEntry[]>(() =>
    (restored?.entries ?? []).map((entry) => ({
      uid: entry.uid,
      name: entry.name,
      size: entry.size,
      item: entry.item,
      uploadStatus: 'uploaded',
      uploadProgress: 100,
      previewStatus: 'idle',
      indexStatus: 'waiting',
    })),
  );
  const [config, setConfig] = useState<WizardParserConfig>(
    () => restored?.config ?? toWizardConfig(initialConfig),
  );
  const [activeUid, setActiveUid] = useState<string | null>(
    () => restored?.activeUid ?? null,
  );
  const [busy, setBusy] = useState(false);
  const [started, setStarted] = useState(false);
  const toastRef = useRef(toast);
  const entriesRef = useRef(entries);
  const startedRef = useRef(false);
  const removedUidsRef = useRef<Set<string>>(new Set());
  // 在 effect 中同步最新 toast 引用：render 阶段直接写 ref 违反 react-hooks/refs，
  // 该 ref 仅在异步回调内核中读取，effect 内更新时机足够。
  useEffect(() => {
    toastRef.current = toast;
  }, [toast]);

  useEffect(() => {
    entriesRef.current = entries;
  }, [entries]);

  // 页面模式下未点击「开始上传」就离开：撤销已经直传到后端的文件，避免留下孤儿条目。
  useEffect(() => {
    if (!persist) return;
    return () => {
      if (startedRef.current) return;
      for (const entry of entriesRef.current) {
        removedUidsRef.current.add(entry.uid);
        if (entry.item) {
          void deleteKnowledgeItem(entry.item.id).catch(() => undefined);
        }
      }
    };
  }, [persist]);

  const patchEntry = useCallback(
    (uid: string, patch: Partial<WizardFileEntry>) => {
      setEntries((prev) =>
        prev.map((entry) => (entry.uid === uid ? { ...entry, ...patch } : entry)),
      );
    },
    [],
  );

  const uploadOne = useCallback(
    async (entry: WizardFileEntry) => {
      if (!entry.file) {
        patchEntry(entry.uid, {
          uploadStatus: 'failed',
          uploadError: t('knowledgeItems.wizard.select.uploadFailed', {
            defaultValue: '上传失败',
          }),
        });
        return;
      }
      try {
        // 上传与归属同一请求原子完成（knowledge_base_id 随表单提交）。
        const item = await uploadKnowledgeItem(
          entry.file,
          entry.name,
          (percent) => patchEntry(entry.uid, { uploadProgress: percent }),
          kbId,
        );
        if (removedUidsRef.current.has(entry.uid)) {
          // 上传期间用户已移除文件或离开向导：补删刚创建的后台条目，避免孤儿文件。
          void deleteKnowledgeItem(item.id).catch(() => undefined);
          return;
        }
        patchEntry(entry.uid, {
          uploadStatus: 'uploaded',
          uploadProgress: 100,
          item,
        });
        setActiveUid((prev) => prev ?? entry.uid);
      } catch (err) {
        patchEntry(entry.uid, {
          uploadStatus: 'failed',
          uploadError: errorMessage(
            err,
            t('knowledgeItems.wizard.select.uploadFailed', {
              defaultValue: '上传失败',
            }),
          ),
        });
      }
    },
    [kbId, patchEntry, t],
  );

  const addFiles = useCallback(
    (files: File[]) => {
      if (files.length === 0) return;
      const room = WIZARD_MAX_FILES - entries.length;
      if (room <= 0) {
        toast(
          t('knowledgeItems.wizard.select.tooMany', {
            max: WIZARD_MAX_FILES,
            defaultValue: '单次最多上传 {{max}} 个文件',
          }),
          'error',
        );
        return;
      }
      const accepted: WizardFileEntry[] = [];
      for (const file of files.slice(0, room)) {
        const error = validateWizardFile(file);
        if (error === 'typeDenied') {
          toast(
            t('knowledgeItems.upload.typeDenied', { name: file.name }),
            'error',
          );
          continue;
        }
        if (error === 'tooLarge') {
          toast(
            t('knowledgeItems.upload.tooLarge', { name: file.name }),
            'error',
          );
          continue;
        }
        if (error === 'empty') {
          toast(
            t('knowledgeItems.upload.emptyFile', { name: file.name }),
            'error',
          );
          continue;
        }
        accepted.push({
          uid: newUid(),
          file,
          name: file.name,
          size: file.size,
          uploadStatus: 'uploading',
          uploadProgress: 0,
          previewStatus: 'idle',
          indexStatus: 'waiting',
        });
      }
      if (files.length > room) {
        toast(
          t('knowledgeItems.wizard.select.tooMany', {
            max: WIZARD_MAX_FILES,
            defaultValue: '单次最多上传 {{max}} 个文件',
          }),
          'error',
        );
      }
      if (accepted.length === 0) return;
      setEntries((prev) => [...prev, ...accepted]);
      accepted.forEach((entry) => void uploadOne(entry));
    },
    [entries.length, t, toast, uploadOne],
  );

  const removeFile = useCallback(
    async (uid: string) => {
      const entry = entries.find((item) => item.uid === uid);
      if (entry?.item) {
        try {
          await deleteKnowledgeItem(entry.item.id);
        } catch (err) {
          toast(
            errorMessage(
              err,
              t('knowledgeItems.wizard.select.removeFailed', {
                defaultValue: '删除文件失败，请重试',
              }),
            ),
            'error',
          );
          return;
        }
      }
      removedUidsRef.current.add(uid);
      setEntries((prev) => prev.filter((item) => item.uid !== uid));
      setActiveUid((prev) => (prev === uid ? null : prev));
    },
    [entries, t, toast],
  );

  const retryUpload = useCallback(
    (uid: string) => {
      const entry = entries.find((item) => item.uid === uid);
      if (!entry) return;
      patchEntry(uid, { uploadStatus: 'uploading', uploadProgress: 0, uploadError: undefined });
      void uploadOne(entry);
    },
    [entries, patchEntry, uploadOne],
  );

  const previewFor = useCallback(
    async (uid: string) => {
      const entry = entries.find((item) => item.uid === uid);
      if (!entry?.item) return;
      patchEntry(uid, { previewStatus: 'loading', previewError: undefined });
      try {
        const preview = await previewKnowledgeItemParse(entry.item.id, {
          limit: PREVIEW_LIMIT,
          chunkSize: config.chunkSize,
          overlap: config.overlap,
          chunkCondition: config.chunkCondition,
          chunkLengthThreshold: config.chunkLengthThreshold,
          processingMode: config.processingMode,
          pdfEnhancedParsing: config.pdfEnhancedParsing,
        });
        patchEntry(uid, { previewStatus: 'ready', preview });
      } catch (err) {
        patchEntry(uid, {
          previewStatus: 'error',
          previewError: errorMessage(
            err,
            t('knowledgeItems.wizard.preview.failed', {
              defaultValue: '解析失败，请调整参数后重试',
            }),
          ),
        });
      }
    },
    [config, entries, patchEntry, t],
  );

  const saveConfig = useCallback(async (): Promise<boolean> => {
    setBusy(true);
    try {
      await updateKbParserConfig(kbId, config);
      return true;
    } catch (err) {
      toast(
        errorMessage(
          err,
          t('knowledgeItems.wizard.config.saveFailed', {
            defaultValue: '参数保存失败，请重试',
          }),
        ),
        'error',
      );
      return false;
    } finally {
      setBusy(false);
    }
  }, [config, kbId, t, toast]);

  const goNext = useCallback(async () => {
    if (step === 1) {
      if (entries.length === 0) return;
      setStep(2);
      return;
    }
    if (step === 2) {
      const ok = await saveConfig();
      if (!ok) return;
      setStep(3);
      return;
    }
    setStep((prev) => (prev < 4 ? ((prev + 1) as WizardStep) : prev));
  }, [entries.length, saveConfig, step]);

  const goBack = useCallback(() => {
    setStep((prev) => (prev > 1 ? ((prev - 1) as WizardStep) : prev));
  }, []);

  // 进入预览步骤时自动预览当前选中的文件（少一次点击）。
  useEffect(() => {
    if (step !== 3) return;
    const target =
      entries.find((entry) => entry.uid === activeUid && entry.item) ??
      entries.find((entry) => entry.item);
    if (!target) return;
    if (!activeUid) setActiveUid(target.uid);
    if (target.previewStatus === 'idle') void previewFor(target.uid);
  }, [activeUid, entries, previewFor, step]);

  const startUpload = useCallback(async () => {
    startedRef.current = true;
    setStarted(true);
    const documents = entries.filter(
      (entry) => entry.uploadStatus === 'uploaded' && entry.item,
    );
    // 图片等非文档条目没有分块概念：直接标记「无需索引」。
    setEntries((prev) =>
      prev.map((entry) =>
        entry.uploadStatus === 'uploaded' &&
        entry.item &&
        entry.item.knowledgeItemType !== 'document'
          ? { ...entry, indexStatus: 'skipped' }
          : entry,
      ),
    );
    for (const entry of documents) {
      if (entry.item!.knowledgeItemType !== 'document') continue;
      try {
        await indexKnowledgeItem(entry.item!.id);
        patchEntry(entry.uid, { indexStatus: 'indexing' });
      } catch (err) {
        patchEntry(entry.uid, {
          indexStatus: 'failed',
          indexError: errorMessage(
            err,
            t('knowledgeItems.wizard.confirm.indexFailed', {
              defaultValue: '索引启动失败',
            }),
          ),
        });
      }
    }
  }, [entries, patchEntry, t]);

  const indexingIds = useMemo(
    () =>
      entries
        .filter((entry) => entry.indexStatus === 'indexing' && entry.item)
        .map((entry) => entry.item!.id),
    [entries],
  );
  const indexingKey = indexingIds.join(',');

  useEffect(() => {
    if (!indexingKey) return;
    const ids = indexingKey.split(',');
    let cancelled = false;

    const tick = async () => {
      try {
        const progress = await getIndexProgressBatch(ids);
        if (cancelled) return;
        setEntries((prev) =>
          prev.map((entry) => {
            const id = entry.item?.id;
            if (!id || entry.indexStatus !== 'indexing') return entry;
            const current = progress[id];
            if (!current) return entry;
            if (current.stage === 'done') {
              return { ...entry, indexStatus: 'done', indexPercentage: 100 };
            }
            if (current.stage === 'failed') {
              return {
                ...entry,
                indexStatus: 'failed',
                indexError: current.message,
              };
            }
            return { ...entry, indexPercentage: current.percentage };
          }),
        );
      } catch {
        // 轮询偶发失败不改变状态，下个 tick 继续。
      }
    };

    const timer = setInterval(() => void tick(), INDEX_POLL_MS);
    void tick();
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [indexingKey]);

  const pending = entries.some((entry) => entry.indexStatus === 'indexing');
  const allSettled =
    started &&
    entries.length > 0 &&
    !pending &&
    entries.every(
      (entry) =>
        entry.indexStatus === 'done' ||
        entry.indexStatus === 'failed' ||
        entry.indexStatus === 'skipped',
    );

  const stats = useMemo(
    () => ({
      total: entries.length,
      totalSize: entries.reduce((sum, entry) => sum + entry.size, 0),
      uploading: entries.filter((entry) => entry.uploadStatus === 'uploading')
        .length,
      failedUpload: entries.filter((entry) => entry.uploadStatus === 'failed')
        .length,
    }),
    [entries],
  );

  // 每步/每次改参数都写回，刷新后还能接着填。
  useEffect(() => {
    if (!persist) return;
    saveImportWizardState(kbId, { step, entries, config, activeUid });
  }, [activeUid, config, entries, kbId, persist, step]);

  // 恢复出来的条目可能已被删除或清理：只留仍能取到的；全失效则退回第 1 步。
  const restoreCheckedRef = useRef(false);
  useEffect(() => {
    if (!persist || restoreCheckedRef.current) return;
    restoreCheckedRef.current = true;
    const snapshot = entries.filter((entry) => entry.item);
    if (snapshot.length === 0) return;
    void (async () => {
      const results = await Promise.allSettled(
        snapshot.map((entry) => getKnowledgeItem(entry.item!.id)),
      );
      const alive = new Set(
        snapshot
          .filter((_, index) => results[index].status === 'fulfilled')
          .map((entry) => entry.uid),
      );
      if (alive.size === snapshot.length) return;
      setEntries((prev) =>
        prev.filter((entry) => !entry.item || alive.has(entry.uid)),
      );
      if (alive.size === 0) {
        setStep(1);
        setActiveUid(null);
        toastRef.current(
          t('knowledgeItems.wizard.page.expired', {
            defaultValue: '上次未完成的导入文件已失效，请重新选择',
          }),
          'error',
        );
      }
    })();
  }, [entries, persist, t]);

  /** 离开页面/放弃导入：清掉续填缓存，避免下次进来恢复出半截任务。 */
  const close = useCallback(() => {
    if (persist) clearImportWizardState(kbId);
    onClose();
  }, [kbId, onClose, persist]);

  const finish = useCallback(() => {
    if (persist) clearImportWizardState(kbId);
    onFinished();
  }, [kbId, onFinished, persist]);

  return {
    step,
    entries,
    config,
    setConfig,
    activeUid,
    setActiveUid,
    busy,
    started,
    pending,
    allSettled,
    stats,
    addFiles,
    removeFile,
    retryUpload,
    previewFor,
    goNext,
    goBack,
    startUpload,
    close,
    finish,
    defaultConfig: DEFAULT_WIZARD_CONFIG,
    formatSize: formatFileSize,
    resolveFileMime: resolveMime,
  };
}

export type ImportWizardController = ReturnType<typeof useImportWizard>;