import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  assignKnowledgeItemToKb,
  updateKbParserConfig,
  type KbParserConfig,
} from '@/data/knowledge_bases';
import {
  getIndexProgressBatch,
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
}: UseImportWizardOptions) {
  const { t } = useTranslation();
  const { toast } = useToast();

  const [step, setStep] = useState<WizardStep>(1);
  const [entries, setEntries] = useState<WizardFileEntry[]>([]);
  const [config, setConfig] = useState<WizardParserConfig>(() =>
    toWizardConfig(initialConfig),
  );
  const [activeUid, setActiveUid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [started, setStarted] = useState(false);
  const toastRef = useRef(toast);
  toastRef.current = toast;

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
      try {
        const item = await uploadKnowledgeItem(entry.file, entry.name, (percent) =>
          patchEntry(entry.uid, { uploadProgress: percent }),
        );
        await assignKnowledgeItemToKb(item.id, kbId);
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

  const removeFile = useCallback((uid: string) => {
    setEntries((prev) => prev.filter((entry) => entry.uid !== uid));
    setActiveUid((prev) => (prev === uid ? null : prev));
  }, []);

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
    close: onClose,
    finish: onFinished,
    defaultConfig: DEFAULT_WIZARD_CONFIG,
    formatSize: formatFileSize,
    resolveFileMime: resolveMime,
  };
}

export type ImportWizardController = ReturnType<typeof useImportWizard>;
