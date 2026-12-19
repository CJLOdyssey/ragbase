import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  assignKnowledgeItemToKb,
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
  WIZARD_MAX_DOC_BYTES,
  WIZARD_MAX_FILES,
} from '../knowledge_item_formats';
import {
  DEFAULT_WIZARD_CONFIG,
  toWizardConfig,
  toWizardParseOptions,
  type WizardFileEntry,
  type WizardParserConfig,
  type WizardStep,
} from './import_wizard_types';
const INDEX_POLL_MS = 2000;
const PREVIEW_LIMIT = 10;

/**
 * 失败一律带上错误码：优先用后端业务码（如 KNOWLEDGE_003），
 * 没有业务码时退回 HTTP 状态码，便于用户口述、客服与日志对齐。
 */
function withCode(err: unknown, text: string): string {
  const anyErr = err as { status?: number; errorCode?: string | null };
  const code =
    typeof anyErr?.errorCode === 'string' && anyErr.errorCode
      ? anyErr.errorCode
      : typeof anyErr?.status === 'number' && anyErr.status
        ? String(anyErr.status)
        : null;
  if (!code) return text;
  return text.includes(`（${code}）`) ? text : `${text}（${code}）`;
}

function errorMessage(err: unknown, fallback: string): string {
  const anyErr = err as {
    response?: { data?: { detail?: string | { error?: { message?: string } } } };
    message?: string;
  };
  const detail = anyErr?.response?.data?.detail;
  if (typeof detail === 'string') return withCode(err, detail);
  const nested = detail?.error?.message;
  if (typeof nested === 'string' && nested) return withCode(err, nested);
  return withCode(err, anyErr?.message || fallback);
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

  // 导入是一次性任务：每次进入都从第 1 步开始，不做跨会话续填。
  const [step, setStep] = useState<WizardStep>(1);
  const [entries, setEntries] = useState<WizardFileEntry[]>([]);
  const [config, setConfig] = useState<WizardParserConfig>(() =>
    toWizardConfig(initialConfig),
  );
  const [activeUid, setActiveUid] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const toastRef = useRef(toast);
  const entriesRef = useRef(entries);
  const startedRef = useRef(false);
  const removedUidsRef = useRef<Set<string>>(new Set());
  const previewSeqRef = useRef<Record<string, number>>({});
  // 在 effect 中同步最新 toast 引用：render 阶段直接写 ref 违反 react-hooks/refs，
  // 该 ref 仅在异步回调内核中读取，effect 内更新时机足够。
  useEffect(() => {
    toastRef.current = toast;
  }, [toast]);

  useEffect(() => {
    entriesRef.current = entries;
  }, [entries]);

  // 未点击「开始上传」就离开：撤销已经直传到后端的文件，避免留下孤儿条目。
  useEffect(() => {
    return () => {
      if (startedRef.current) return;
      for (const entry of entriesRef.current) {
        removedUidsRef.current.add(entry.uid);
        if (entry.item) {
          void deleteKnowledgeItem(entry.item.id).catch(() => undefined);
        }
      }
    };
  }, []);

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
        let item = await uploadKnowledgeItem(
          entry.file,
          entry.name,
          (percent) => patchEntry(entry.uid, { uploadProgress: percent }),
          kbId,
        );
        if (kbId && item.knowledgeBaseId !== kbId) {
          // 防御旧版后端/异常响应未写入归属：在进入后续步骤前补齐；
          // 若归属失败则删除刚上传的条目，避免留下无法索引的孤儿文件。
          try {
            await assignKnowledgeItemToKb(item.id, kbId);
            item = { ...item, knowledgeBaseId: kbId };
          } catch (assignErr) {
            await deleteKnowledgeItem(item.id).catch(() => undefined);
            throw assignErr;
          }
        }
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
      // 批量选择时逐条弹窗会刷屏：同原因合并成一条，单个文件才点名说明。
      const rejected = {
        type: [] as string[],
        size: [] as string[],
        empty: [] as string[],
      };
      for (const file of files.slice(0, room)) {
        const error = validateWizardFile(file);
        if (error === 'typeDenied') {
          rejected.type.push(file.name);
          continue;
        }
        if (error === 'tooLarge') {
          rejected.size.push(file.name);
          continue;
        }
        if (error === 'empty') {
          rejected.empty.push(file.name);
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
      const maxMb = Math.round(WIZARD_MAX_DOC_BYTES / (1024 * 1024));
      const reportRejected = (
        names: string[],
        oneKey: string,
        manyKey: string,
        extra: Record<string, unknown> = {},
      ) => {
        if (names.length === 1) {
          toast(t(oneKey, { name: names[0], ...extra }), 'error');
        } else if (names.length > 1) {
          toast(t(manyKey, { count: names.length, ...extra }), 'error');
        }
      };
      reportRejected(
        rejected.type,
        'knowledgeItems.upload.typeDenied',
        'knowledgeItems.wizard.select.rejectType',
      );
      reportRejected(
        rejected.size,
        'knowledgeItems.upload.tooLarge',
        'knowledgeItems.wizard.select.rejectSize',
        { size: maxMb },
      );
      reportRejected(
        rejected.empty,
        'knowledgeItems.upload.emptyFile',
        'knowledgeItems.wizard.select.rejectEmpty',
      );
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
      const seq = (previewSeqRef.current[uid] ?? 0) + 1;
      previewSeqRef.current[uid] = seq;
      patchEntry(uid, {
        previewStatus: 'loading',
        previewError: undefined,
        preview: undefined,
      });
      try {
        const preview = await previewKnowledgeItemParse(entry.item.id, {
          limit: PREVIEW_LIMIT,
          ...toWizardParseOptions(config),
        } as Parameters<typeof previewKnowledgeItemParse>[1]);
        if (previewSeqRef.current[uid] !== seq) return;
        patchEntry(uid, { previewStatus: 'ready', preview });
      } catch (err) {
        if (previewSeqRef.current[uid] !== seq) return;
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

  const goNext = useCallback(async () => {
    if (step === 1) {
      if (entries.length === 0) return;
      setStep(2);
      return;
    }
    if (step === 2) {
      // 参数只作用于本次导入：随索引请求下发，不写知识库默认值。
      // 参数已变：清空旧的预览结果/错误并作废在飞请求，
      // 进入第 3 步后按新参数重新解析。
      for (const entry of entriesRef.current) {
        previewSeqRef.current[entry.uid] =
          (previewSeqRef.current[entry.uid] ?? 0) + 1;
      }
      setEntries((prev) =>
        prev.map((entry) =>
          entry.item?.knowledgeItemType === 'document'
            ? {
                ...entry,
                previewStatus: 'idle',
                preview: undefined,
                previewError: undefined,
              }
            : entry,
        ),
      );
      setStep(3);
      return;
    }
    setStep((prev) => (prev < 4 ? ((prev + 1) as WizardStep) : prev));
  }, [entries.length, step]);

  const goBack = useCallback(() => {
    setStep((prev) => (prev > 1 ? ((prev - 1) as WizardStep) : prev));
  }, []);

  // 预览不自动触发：进入第 3 步后由用户点击左侧文件才加载分块（与实拍流程一致）。

  /**
   * 取消某个文件的导入：把仍在处理中的条目置为「已取消」并停止轮询。
   * 后端索引接口没有撤销能力，取消只作用于本次向导的跟踪与后续完成态判断。
   */
  const cancelUpload = useCallback(
    (uid: string) => {
      const target = entries.find((entry) => entry.uid === uid);
      if (
        !target ||
        (target.indexStatus !== 'indexing' && target.indexStatus !== 'waiting')
      ) {
        return;
      }
      setEntries((prev) =>
        prev.map((entry) =>
          entry.uid === uid ? { ...entry, indexStatus: 'canceled' } : entry,
        ),
      );
      toast(
        t('knowledgeItems.wizard.confirm.canceledToast', {
          name: target.name,
          defaultValue: '已取消上传：{{name}}',
        }),
      );
    },
    [entries, t, toast],
  );

  const startUpload = useCallback(async () => {
    startedRef.current = true;
    setStarted(true);
    const documents = entries.filter(
      (entry) => entry.uploadStatus === 'uploaded' && entry.item,
    );
    // 图片等非文档条目没有分块概念：直接标记「无需索引」；
    // 上传失败的条目没有后台记录可索引，标记为失败并沿用上传错误原因，
    // 否则它会一直停在「等待中」，让完成按钮永远不可用。
    setEntries((prev) =>
      prev.map((entry) => {
        if (entry.uploadStatus === 'failed') {
          return {
            ...entry,
            indexStatus: 'failed',
            indexError:
              entry.uploadError ??
              t('knowledgeItems.wizard.select.uploadFailed', {
                defaultValue: '上传失败',
              }),
          };
        }
        if (
          entry.uploadStatus === 'uploaded' &&
          entry.item &&
          entry.item.knowledgeItemType !== 'document'
        ) {
          return { ...entry, indexStatus: 'skipped' };
        }
        return entry;
      }),
    );
    for (const entry of documents) {
      if (entry.item!.knowledgeItemType !== 'document') continue;
      try {
        let item = entry.item!;
        if (item.knowledgeBaseId !== kbId) {
          // 断点续填的旧缓存可能没有 knowledgeBaseId（例如旧版本未原子归属）：
          // 第 4 步启动索引前补归属，避免后端报「请先将知识条目分配到知识库」。
          await assignKnowledgeItemToKb(item.id, kbId);
          item = { ...item, knowledgeBaseId: kbId };
          patchEntry(entry.uid, { item });
        }
        await indexKnowledgeItem(item.id, toWizardParseOptions(config) as Parameters<typeof indexKnowledgeItem>[1]);
        patchEntry(entry.uid, { indexStatus: 'indexing' });
      } catch (err) {
        patchEntry(entry.uid, {
          indexStatus: 'failed',
          indexError: errorMessage(
            err,
            t('knowledgeItems.wizard.confirm.indexFailed', {
              defaultValue: '索引未能启动，可在列表中重试。',
            }),
          ),
        });
      }
    }
  }, [config, entries, kbId, patchEntry, t]);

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
        // Redis 进度 key 会过期（例如长任务或期间清理）：缺失时回退查询条目持久化
        // 状态，避免向导永远停在「处理中」。
        const missingIds = ids.filter((id) => !progress[id]);
        const fallbackStatus = new Map<
          string,
          { indexed: boolean; indexError?: string | null }
        >();
        if (missingIds.length > 0) {
          await Promise.all(
            missingIds.map(async (id) => {
              try {
                const item = await getKnowledgeItem(id);
                if (item) {
                  fallbackStatus.set(id, {
                    indexed: Boolean(item.indexed),
                    indexError: item.indexError,
                  });
                }
              } catch {
                // 单个条目查询失败留待下个 tick。
              }
            }),
          );
        }
        if (cancelled) return;
        setEntries((prev) =>
          prev.map((entry) => {
            const id = entry.item?.id;
            if (!id || entry.indexStatus !== 'indexing') return entry;
            const current = progress[id];
            if (!current) {
              const fallback = fallbackStatus.get(id);
              if (!fallback) return entry;
              if (fallback.indexed) {
                return { ...entry, indexStatus: 'done', indexPercentage: 100 };
              }
              if (fallback.indexError) {
                return {
                  ...entry,
                  indexStatus: 'failed',
                  indexError: fallback.indexError,
                };
              }
              return entry;
            }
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
        entry.indexStatus === 'skipped' ||
        entry.indexStatus === 'canceled',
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

  const close = useCallback(() => {
    onClose();
  }, [onClose]);

  const finish = useCallback(() => {
    onFinished();
  }, [onFinished]);

  return {
    step,
    entries,
    config,
    setConfig,
    activeUid,
    setActiveUid,
    started,
    pending,
    allSettled,
    stats,
    addFiles,
    removeFile,
    retryUpload,
    previewFor,
    cancelUpload,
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