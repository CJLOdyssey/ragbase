import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { KnowledgeItem } from '../../types/knowledgeItems';
import { assignKnowledgeItemToKb } from '@/data/knowledge_bases';
import {
  deleteKnowledgeItem,
  downloadKnowledgeItemFile,
  importUrl,
  indexKnowledgeItem,
  renameKnowledgeItem,
  retryIndexKnowledgeItem,
  setKnowledgeItemTags,
  uploadKnowledgeItem,
  type IndexProgress,
} from '@/data/knowledge_items';
import type { IndexingEntry } from './knowledgeItemUtils';
import {
  DOC_TYPE_SET,
  IMAGE_TYPE_SET,
  resolveMime,
  WIZARD_MAX_DOC_BYTES,
  WIZARD_MAX_IMAGE_BYTES,
} from './knowledge_item_formats';
import { useToast } from '../../utils/useToast';

const INDEX_POLL_TIMEOUT_MS = 120_000;
const MAX_IMAGE_BYTES = WIZARD_MAX_IMAGE_BYTES;
const MAX_DOC_BYTES = WIZARD_MAX_DOC_BYTES;

/** 从已归一化的 ApiError / Error 中提取后端 detail，失败时回落到通用文案。 */
function resolveErrorMessage(err: unknown, fallback: string): string {
  const anyErr = err as {
    response?: { data?: { detail?: string | { message?: string } } };
    message?: string;
  };
  const detail = anyErr?.response?.data?.detail;
  if (typeof detail === 'string' && detail.trim()) return detail;
  if (detail && typeof detail === 'object' && detail.message?.trim()) return detail.message;
  if (anyErr?.message?.trim()) return anyErr.message;
  return fallback;
}

export function useKnowledgeItemActions(
  setIndexing: React.Dispatch<React.SetStateAction<IndexingEntry[]>>,
  setProgressMap: React.Dispatch<
    React.SetStateAction<Record<string, IndexProgress>>
  >,
  setRenameTarget: (v: KnowledgeItem | null) => void,
  setDeleteTarget: (v: KnowledgeItem | null) => void,
  setUrlImportOpen: (v: boolean) => void,
  setUrlValue: (v: string) => void,
  setUrlName: (v: string) => void,
  urlValue: string,
  urlName: string,
  /** 详情页数据集视图：新上传/URL 导入的条目自动归入当前知识库。 */
  defaultKbId?: string,
) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const uploadMutation = useMutation({
    // 数据集页内上传：knowledge_base_id 随上传请求一并提交（后端原子归属），
    // 不再有「上传成功但归属失败 → 条目遗落为未分类」的中间态。
    mutationFn: (file: File) =>
      defaultKbId
        ? uploadKnowledgeItem(file, undefined, undefined, defaultKbId)
        : uploadKnowledgeItem(file),
    onSuccess: async (created) => {
      const assigned =
        !defaultKbId || created.knowledgeBaseId === defaultKbId;
      queryClient.invalidateQueries({ queryKey: ['knowledgeItems'] });
      queryClient.invalidateQueries({ queryKey: ['knowledge-bases'] });

      if (defaultKbId && !assigned) {
        // 防御：后端返回的归属与目标不一致时明确报错，不再假装成功。
        toast(t('toast.error'), 'error');
        return;
      }

      // 数据集页（已归属当前知识库）上传后自动排队索引；独立页上传的
      // 条目尚未归属任何知识库，不能直接索引。
      if (defaultKbId && assigned && created.knowledgeItemType === 'document') {
        try {
          await indexKnowledgeItem(created.id);
          await queryClient.invalidateQueries({ queryKey: ['knowledgeItems'] });
          setIndexing((prev) => [
            ...prev,
            { id: created.id, deadline: Date.now() + INDEX_POLL_TIMEOUT_MS },
          ]);
          setProgressMap((prev) => {
            const next = { ...prev };
            delete next[created.id];
            return next;
          });
        } catch {
          await queryClient.invalidateQueries({ queryKey: ['knowledgeItems'] });
          toast(
            t('knowledgeItems.upload.indexFailed', {
              defaultValue: '上传成功，但索引启动失败，请在列表中手动建立索引',
            }),
            'error',
          );
          return;
        }
      }
      toast(t('knowledgeItems.upload.success'), 'success');
    },
    onError: () => toast(t('knowledgeItems.upload.failed'), 'error'),
  });

  const renameMutation = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      renameKnowledgeItem(id, name),
    onSuccess: (_, { id }) => {
      queryClient.invalidateQueries({ queryKey: ['knowledgeItems'] });
      queryClient.invalidateQueries({ queryKey: ['knowledge-item-detail', id] });
      setRenameTarget(null);
    },
    onError: (err) =>
      toast(resolveErrorMessage(err, t('toast.error')), 'error'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteKnowledgeItem(id),
    onSuccess: async (_, id) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['knowledgeItems'] }),
        queryClient.invalidateQueries({ queryKey: ['knowledge-bases'] }),
        queryClient.invalidateQueries({ queryKey: ['knowledge-item-detail', id] }),
      ]);
      setDeleteTarget(null);
      toast(t('knowledgeItems.list.deleteSuccess'), 'success');
    },
    onError: (err) =>
      toast(resolveErrorMessage(err, t('toast.error')), 'error'),
  });

  const indexMutation = useMutation({
    mutationFn: (id: string) => indexKnowledgeItem(id),
    onSuccess: async (_, id) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['knowledgeItems'] }),
        queryClient.invalidateQueries({ queryKey: ['knowledge-item-detail', id] }),
      ]);
      setIndexing((prev) => [
        ...prev,
        { id, deadline: Date.now() + INDEX_POLL_TIMEOUT_MS },
      ]);
      setProgressMap((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      toast(t('knowledgeItems.list.indexSuccess'), 'success');
    },
    onError: (err) =>
      toast(resolveErrorMessage(err, t('knowledgeItems.list.indexFailed')), 'error'),
  });

  const retryIndexMutation = useMutation({
    mutationFn: (id: string) => retryIndexKnowledgeItem(id),
    onSuccess: async (_, id) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['knowledgeItems'] }),
        queryClient.invalidateQueries({ queryKey: ['knowledge-item-detail', id] }),
      ]);
      setIndexing((prev) => [
        ...prev,
        { id, deadline: Date.now() + INDEX_POLL_TIMEOUT_MS },
      ]);
      setProgressMap((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      toast(t('knowledgeItems.list.retrySuccess'), 'success');
    },
    onError: (err) =>
      toast(resolveErrorMessage(err, t('knowledgeItems.list.retryFailed')), 'error'),
  });

  // 归属 KB（不触发索引 — 顺序硬约束：先分配再索引，KB 决定向量空间）
  const assignMutation = useMutation({
    mutationFn: ({
      knowledgeItemId,
      kbId,
    }: {
      knowledgeItemId: string;
      kbId: string;
    }) => assignKnowledgeItemToKb(knowledgeItemId, kbId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['knowledgeItems'] });
      queryClient.invalidateQueries({ queryKey: ['knowledge-bases'] });
      toast(t('knowledgeItems.uncategorized.assignSuccess'), 'success');
    },
    onError: () => toast(t('toast.error'), 'error'),
  });

  const urlImportMutation = useMutation({
    // 提交前统一 trim 并在 hook 侧校验 URL 格式（input type=url 未包在
    // form 中，浏览器校验不触发）；失败给结构化提示而非静默。
    mutationFn: () => {
      const trimmed = urlValue.trim();
      let parsed: URL;
      try {
        parsed = new URL(trimmed);
      } catch {
        throw new Error(t('knowledgeItems.urlImport.invalidUrl'));
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error(t('knowledgeItems.urlImport.invalidUrl'));
      }
      return importUrl(trimmed, urlName.trim() || undefined, defaultKbId);
    },
    onSuccess: async (created) => {
      const assigned =
        !defaultKbId || created.knowledgeBaseId === defaultKbId;
      queryClient.invalidateQueries({ queryKey: ['knowledgeItems'] });
      queryClient.invalidateQueries({ queryKey: ['knowledge-bases'] });
      if (defaultKbId && !assigned) {
        toast(t('toast.error'), 'error');
        return;
      }
      if (defaultKbId && assigned && created.knowledgeItemType === 'document') {
        try {
          await indexKnowledgeItem(created.id);
          await queryClient.invalidateQueries({ queryKey: ['knowledgeItems'] });
          setIndexing((prev) => [
            ...prev,
            { id: created.id, deadline: Date.now() + INDEX_POLL_TIMEOUT_MS },
          ]);
          setProgressMap((prev) => {
            const next = { ...prev };
            delete next[created.id];
            return next;
          });
        } catch {
          await queryClient.invalidateQueries({ queryKey: ['knowledgeItems'] });
          setUrlImportOpen(false);
          setUrlValue('');
          setUrlName('');
          toast(
            t('knowledgeItems.upload.indexFailed', {
              defaultValue: '上传成功，但索引启动失败，请在列表中手动建立索引',
            }),
            'error',
          );
          return;
        }
      }
      setUrlImportOpen(false);
      setUrlValue('');
      setUrlName('');
      toast(t('knowledgeItems.upload.success'), 'success');
    },
    onError: (err: unknown) => {
      // 后端对 Google 私有文档会返回可操作提示，优先展示
      toast(resolveErrorMessage(err, t('knowledgeItems.urlImport.failed')), 'error');
    },
  });

  const validateAndUpload = (file: File) => {
    // MIME 缺失时按扩展名补全；白名单与菜单使用同一份定义。
    const mime = resolveMime(file);
    const allowed = IMAGE_TYPE_SET.has(mime) || DOC_TYPE_SET.has(mime);
    if (!allowed) {
      toast(
        t('knowledgeItems.upload.typeDenied', { name: file.name }),
        'error',
      );
      return;
    }
    if (file.size <= 0) {
      toast(
        t('knowledgeItems.upload.emptyFile', { name: file.name }),
        'error',
      );
      return;
    }
    const limit = IMAGE_TYPE_SET.has(mime) ? MAX_IMAGE_BYTES : MAX_DOC_BYTES;
    if (file.size > limit) {
      toast(
        t('knowledgeItems.upload.tooLarge', {
          name: file.name,
          size: Math.round(limit / (1024 * 1024)),
        }),
        'error',
      );
      return;
    }
    uploadMutation.mutate(file);
  };

  const setTagsMutation = useMutation({
    mutationFn: (vars: { id: string; tags: string[] }) =>
      setKnowledgeItemTags(vars.id, vars.tags),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['knowledgeItems'] });
    },
    onError: () => toast(t('toast.error'), 'error'),
  });

  const handleDownload = async (
    knowledge_item: KnowledgeItem,
  ): Promise<void> => {
    try {
      await downloadKnowledgeItemFile(knowledge_item.id, knowledge_item.name);
      toast(
        t('common.downloadSuccess', { defaultValue: '下载已开始' }),
        'success',
      );
    } catch {
      toast(t('common.downloadFailed', { defaultValue: '下载失败' }), 'error');
    }
  };

  return {
    uploadMutation,
    renameMutation,
    deleteMutation,
    indexMutation,
    retryIndexMutation,
    assignMutation,
    urlImportMutation,
    setTagsMutation,
    handleDownload,
    validateAndUpload,
  };
}
