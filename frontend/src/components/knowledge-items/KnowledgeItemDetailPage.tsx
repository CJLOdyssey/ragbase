import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Dropdown } from 'antd';
import {
  ArrowLeft,
  FileText,
  List,
  MoreHorizontal,
  Search,
} from '@/components/icons/modules';
import type { KnowledgeItemChunk } from '../../api/client/knowledgeItems';
import {
  deleteKnowledgeItem,
  deleteKnowledgeItemChunk,
  getIndexProgress,
  getKnowledgeItem,
  indexKnowledgeItem,
  listAllKnowledgeItemChunks,
  renameKnowledgeItem,
  retryIndexKnowledgeItem,
  setKnowledgeItemTags,
  toggleKnowledgeItemChunk,
} from '@/data/knowledge_items';
import {
  assignKnowledgeItemToKb,
  listKnowledgeBases,
} from '@/data/knowledge_bases';
import { useKbDetail } from '../knowledge-base/detail/useKbDetail';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';
import LoadingState from '../shared/LoadingState';
import EmptyState from '../shared/EmptyState';
import ConfirmDialog from '../shared/ConfirmDialog';
import { StatusPill } from '../shared/list/badges';
import { statusColor } from '../shared/statusColors';
import ChunkCard from './ChunkCard';
import KnowledgeItemInfoPanel from './KnowledgeItemInfoPanel';
import InsertIndexModal from './InsertIndexModal';
import KnowledgeItemsRenameModal from './KnowledgeItemsRenameModal';
import TagEditModal from './TagEditModal';
import { getKnowledgeItemStatus } from './knowledgeItemUtils';
import { useToast } from '../../utils/useToast';
import { exportChunks, type ChunkExportFormat } from './chunkExport';

const INDEX_POLL_TIMEOUT_MS = 5 * 60 * 1000;

function errorText(err: unknown, fallback: string): string {
  const message = (err as { message?: string } | null)?.message;
  return message || fallback;
}

/**
 * 资源详情页 —— 点击资源后跳转到此独立页面（非弹窗）。
 *
 * 布局（对照参考稿）：
 *   第一行：返回
 *   第二行：文件名 + 分隔线以上操作区（导出分块 / 调整训练参数 / 插入）
 *   第三行：数据统计 + 状态徽标 │ 搜索
 *   主体：左侧分块列表 + 底部「已加载全部」；右侧元数据面板
 *
 * 全部使用项目 token（--color-*）与 src/ui、shared 原语，无自建样式体系。
 */
export default function KnowledgeItemDetailPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  // 路由 /knowledge-items/:id 直接提供参数；空 id 由下方 guard 回退列表页
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [keyword, setKeyword] = useState('');
  const [insertOpen, setInsertOpen] = useState(false);
  const [editingChunk, setEditingChunk] = useState<KnowledgeItemChunk | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<KnowledgeItemChunk | null>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [tagOpen, setTagOpen] = useState(false);
  const [itemDeleteOpen, setItemDeleteOpen] = useState(false);
  const [indexingDeadline, setIndexingDeadline] = useState<number | null>(null);

  const itemQuery = useQuery({
    queryKey: ['knowledge-item-detail', id],
    queryFn: () => getKnowledgeItem(id!),
    enabled: Boolean(id),
  });
  const chunksQuery = useQuery({
    queryKey: ['knowledge_item-chunks', id],
    queryFn: () => listAllKnowledgeItemChunks(id!),
    enabled: Boolean(id),
  });
  const item = itemQuery.data;
  const kbQuery = useKbDetail(item?.knowledgeBaseId ?? undefined);
  const kb = kbQuery.data;
  const kbsQuery = useQuery({
    queryKey: ['knowledge-bases'],
    queryFn: listKnowledgeBases,
  });

  const isDocument = item?.knowledgeItemType === 'document';
  const canIndex = Boolean(isDocument && item?.knowledgeBaseId);
  const progressQuery = useQuery({
    queryKey: ['knowledge-item-progress', id],
    queryFn: () => getIndexProgress(id!),
    enabled: Boolean(id) && canIndex && !item?.indexed,
    refetchInterval: (query) => {
      const stage = query.state.data?.stage;
      if (stage === 'done' || stage === 'failed') return false;
      if (indexingDeadline && Date.now() < indexingDeadline) return 2000;
      return stage ? 2000 : false;
    },
  });
  const progressStage = progressQuery.data?.stage;
  useEffect(() => {
    if (progressStage !== 'done' && progressStage !== 'failed') return;
    void queryClient.invalidateQueries({
      queryKey: ['knowledge-item-detail', id],
    });
    void queryClient.invalidateQueries({
      queryKey: ['knowledge_item-chunks', id],
    });
  }, [progressStage, id, queryClient]);

  const fallbackError = t('toast.error', { defaultValue: '操作失败' });

  const toggleMutation = useMutation({
    mutationFn: (v: { chunkId: string; enabled: boolean }) =>
      toggleKnowledgeItemChunk(id!, v.chunkId, v.enabled),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ['knowledge_item-chunks', id] }),
    onError: (err) => toast(errorText(err, fallbackError), 'error'),
  });
  const deleteMutation = useMutation({
    mutationFn: (chunkId: string) => deleteKnowledgeItemChunk(id!, chunkId),
    onSuccess: () => {
      setDeleteTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['knowledge_item-chunks', id] });
      void queryClient.invalidateQueries({ queryKey: ['knowledge-item-detail', id] });
    },
    onError: (err) => toast(errorText(err, fallbackError), 'error'),
  });
  const indexMutation = useMutation({
    mutationFn: async (mode: 'index' | 'retry') => {
      if (mode === 'retry') {
        await retryIndexKnowledgeItem(id!);
      } else {
        await indexKnowledgeItem(id!);
      }
    },
    onSuccess: () => {
      setIndexingDeadline(Date.now() + INDEX_POLL_TIMEOUT_MS);
      void queryClient.invalidateQueries({
        queryKey: ['knowledge-item-progress', id],
      });
      toast(
        t('knowledgeItems.list.indexSuccess'),
        'success',
      );
    },
    onError: (err) => toast(errorText(err, fallbackError), 'error'),
  });
  const renameMutation = useMutation({
    mutationFn: (name: string) => renameKnowledgeItem(id!, name),
    onSuccess: () => {
      setRenameOpen(false);
      toast(
        t('knowledgeItems.detail.renamed', { defaultValue: '重命名成功' }),
        'success',
      );
      refresh();
      void queryClient.invalidateQueries({ queryKey: ['knowledgeItems'] });
    },
    onError: (err) => toast(errorText(err, fallbackError), 'error'),
  });
  const tagsMutation = useMutation({
    mutationFn: (tags: string[]) => setKnowledgeItemTags(id!, tags),
    onSuccess: () => {
      setTagOpen(false);
      toast(
        t('knowledgeItems.detail.tagsUpdated', { defaultValue: '标签已更新' }),
        'success',
      );
      refresh();
      void queryClient.invalidateQueries({ queryKey: ['knowledgeItems'] });
    },
    onError: (err) => toast(errorText(err, fallbackError), 'error'),
  });
  const assignMutation = useMutation({
    mutationFn: (kbId: string | null) => assignKnowledgeItemToKb(id!, kbId),
    onSuccess: () => {
      toast(t('knowledgeItems.uncategorized.assignSuccess'), 'success');
      refresh();
      void queryClient.invalidateQueries({ queryKey: ['knowledgeItems'] });
      void queryClient.invalidateQueries({ queryKey: ['knowledge-bases'] });
    },
    onError: (err) => toast(errorText(err, fallbackError), 'error'),
  });
  const deleteItemMutation = useMutation({
    mutationFn: () => deleteKnowledgeItem(id!),
    onSuccess: () => {
      setItemDeleteOpen(false);
      toast(t('knowledgeItems.list.deleteSuccess'), 'success');
      void queryClient.invalidateQueries({ queryKey: ['knowledgeItems'] });
      void queryClient.invalidateQueries({ queryKey: ['knowledge-bases'] });
      navigate('/knowledge-items');
    },
    onError: (err) => toast(errorText(err, fallbackError), 'error'),
  });

  // QA 模式 / 上下文前缀会把 chunk.text 改写为 Q/A 或带前缀文本，
  // 详情页展示与编辑优先使用 metadata.original_text，保证看到的是原文。
  const allChunks = useMemo(
    () =>
      (chunksQuery.data ?? []).map((chunk) => {
        const original = chunk.metadata?.original_text;
        if (typeof original !== 'string' || !original.trim() || original === chunk.text) {
          return chunk;
        }
        return { ...chunk, text: original };
      }),
    [chunksQuery.data],
  );
  const chunks = useMemo(() => {
    if (!keyword.trim()) return allChunks;
    const kw = keyword.trim().toLowerCase();
    return allChunks.filter(
      (c) =>
        c.text.toLowerCase().includes(kw) ||
        (c.tags ?? []).some((tag) => tag.toLowerCase().includes(kw)),
    );
  }, [allChunks, keyword]);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['knowledge_item-chunks', id] });
    void queryClient.invalidateQueries({ queryKey: ['knowledge-item-detail', id] });
    void queryClient.invalidateQueries({ queryKey: ['knowledge-item-progress', id] });
  };

  const handleExport = (format: ChunkExportFormat) => {
    exportChunks(item?.name ?? 'chunks', allChunks, format);
  };

  const openEditor = (chunk: KnowledgeItemChunk) => setEditingChunk(chunk);

  // 运行时 guard：/:id 缺失（手工改 URL 成 /knowledge-items/）回退列表，
  // 避免三个查询都以 undefined 起跑后落到错误态白屏。
  if (!id) return <Navigate to="/knowledge-items" replace />;
  if (itemQuery.isLoading) return <LoadingState />;
  if (itemQuery.isError || !item) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 h-full py-10">
        <EmptyState title={t('knowledgeItems.detail.notFound')} />
        <UiButton variant="secondary" onClick={() => navigate(-1)}>
          {t('common.back', { defaultValue: '返回' })}
        </UiButton>
      </div>
    );
  }

  const enabledCount = allChunks.filter((c) => c.enabled !== false).length;
  // 有分块才显示「已加载全部」；加载中/空态/错误态下不出现。
  const showList = chunks.length > 0 && !chunksQuery.isLoading;

  const progress = progressQuery.data;
  const liveStage =
    progress?.stage && progress.stage !== 'done' && progress.stage !== 'failed';
  const indexing =
    indexingDeadline !== null || liveStage
      ? [{ id: item.id, deadline: Number.MAX_SAFE_INTEGER }]
      : [];
  const status = getKnowledgeItemStatus(item, indexing, progress);
  const indexActionKey = status === 'failed' ? 'retry' : 'index';
  const indexDisabledReason = !isDocument
    ? t('knowledgeItems.list.documentsOnly')
    : !item.knowledgeBaseId
      ? t('knowledgeItems.detail.assignKbFirst', { defaultValue: '请先归属知识库' })
      : undefined;
  const assignChildren: { key: string; label: string; disabled?: boolean }[] = [
    ...(kbsQuery.data ?? []).map((entry) => ({
      key: `assign:${entry.id}`,
      label: entry.name,
    })),
    ...(item.knowledgeBaseId
      ? [
          {
            key: 'assign:null',
            label: t('knowledgeItems.detail.unassign', {
              defaultValue: '移出知识库',
            }),
          },
        ]
      : []),
  ];
  if (assignChildren.length === 0) {
    assignChildren.push({
      key: 'assign:empty',
      label: t('common.loading', { defaultValue: '加载中…' }),
      disabled: true,
    });
  }

  return (
    <div className="flex h-full min-h-0 overflow-hidden bg-[var(--color-surface)] text-[var(--color-text-primary)]">
      {/* ── 左侧内容列 ───────────────────────────────────────── */}
      <main className="flex flex-1 min-w-0 flex-col pl-5 pr-6">
        {/* 顶栏：返回 / 文件名 + 操作（分隔线下沿） */}
        <header className="shrink-0 border-b border-[var(--color-border-subtle)] pb-5 pl-[7px] pt-3.5">
          <UiButton
            type="button"
            variant="unstyled"
            onClick={() => navigate(-1)}
            className="inline-flex h-8 items-center gap-3 rounded-full pr-2 text-[16px] text-[var(--color-text-primary)] transition-colors hover:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--color-border)]">
              <ArrowLeft size={16} />
            </span>
            {t('common.back', { defaultValue: '返回' })}
          </UiButton>

          <div className="mt-[22px] flex items-center gap-3">
            <FileText size={21} className="shrink-0 text-[var(--color-text-muted)]" />
            <h1
              className="m-0 min-w-0 flex-1 truncate text-[21px] font-semibold leading-[1.3] tracking-[0.2px] text-[var(--color-text-primary)]"
              title={item.name}
            >
              {item.name}
            </h1>
            <div className="flex shrink-0 items-center gap-2.5">
              {isDocument && !item.indexed ? (
                <UiButton
                  variant="secondary"
                  disabled={!canIndex || indexMutation.isPending}
                  title={indexDisabledReason}
                  onClick={() => indexMutation.mutate(indexActionKey)}
                  data-testid="detail-index-action"
                  className="h-10 px-5 text-[16px] font-normal"
                >
                  {indexMutation.isPending
                    ? t('knowledgeItems.list.indexing')
                    : status === 'failed'
                      ? t('knowledgeItems.list.retry')
                      : t('knowledgeItems.list.index')}
                </UiButton>
              ) : null}
              <Dropdown
                trigger={['click']}
                menu={{
                  items: [
                    { key: 'json', label: t('knowledgeItems.detail.exportJson') },
                    { key: 'csv', label: t('knowledgeItems.detail.exportCsv') },
                    { key: 'markdown', label: t('knowledgeItems.detail.exportMarkdown') },
                  ],
                  onClick: ({ key }) => handleExport(key as ChunkExportFormat),
                }}
              >
                <UiButton
                  variant="secondary"
                  className="h-10 px-5 text-[16px] font-normal"
                >
                  {t('knowledgeItems.detail.exportChunks')}
                </UiButton>
              </Dropdown>
              <UiButton
                variant="secondary"
                disabled
                title={t('knowledgeItems.detail.trainParamsDisabled')}
                className="h-10 px-5 text-[16px] font-normal"
              >
                {t('knowledgeItems.detail.trainParams')}
              </UiButton>
              <UiButton
                variant="secondary"
                disabled={!isDocument || !item.knowledgeBaseId}
                title={
                  !isDocument
                    ? t('knowledgeItems.list.documentsOnly')
                    : !item.knowledgeBaseId
                      ? t('knowledgeItems.detail.assignKbFirst', {
                          defaultValue: '请先归属知识库',
                        })
                      : undefined
                }
                onClick={() => setInsertOpen(true)}
                data-testid="detail-insert-action"
                className="h-10 px-5 text-[16px] font-normal"
              >
                {t('knowledgeItems.detail.insert')}
              </UiButton>
              <Dropdown
                trigger={['click']}
                menu={{
                  items: [
                    {
                      key: 'rename',
                      label: t('knowledgeItems.action.rename', {
                        defaultValue: '重命名',
                      }),
                    },
                    {
                      key: 'tags',
                      label: t('knowledgeItems.action.tags', {
                        defaultValue: '标签',
                      }),
                    },
                    {
                      key: 'assign',
                      label: t('knowledgeItems.uncategorized.assignAction', {
                        defaultValue: '分配知识库',
                      }),
                      children: assignChildren,
                    },
                    { type: 'divider' },
                    {
                      key: 'delete',
                      label: t('knowledgeItems.action.delete', {
                        defaultValue: '删除',
                      }),
                      danger: true,
                    },
                  ],
                  onClick: ({ key }) => {
                    if (key === 'rename') {
                      setRenameValue(item.name);
                      setRenameOpen(true);
                    } else if (key === 'tags') {
                      setTagOpen(true);
                    } else if (key === 'delete') {
                      setItemDeleteOpen(true);
                    } else if (key === 'assign:null') {
                      assignMutation.mutate(null);
                    } else if (key.startsWith('assign:')) {
                      assignMutation.mutate(key.slice('assign:'.length));
                    }
                  },
                }}
              >
                <UiButton
                  variant="secondary"
                  aria-label={t('knowledgeItems.more', { defaultValue: '更多' })}
                  data-testid="detail-more-actions"
                  className="h-10 w-10 p-0"
                >
                  <MoreHorizontal size={18} />
                </UiButton>
              </Dropdown>
            </div>
          </div>
        </header>

        {/* 统计行：组数据 / 状态 │ 搜索 */}
        <div className="flex shrink-0 items-center gap-2.5 pl-[7px] pt-[22px]">
          <List
            size={16}
            aria-hidden
            className="shrink-0 text-[var(--color-text-subtle)]"
          />
          <span className="text-[16px] text-[var(--color-text-secondary)]">
            {t('knowledgeItems.detail.statsLine', {
              data: allChunks.length,
              index: enabledCount,
            })}
          </span>
          <StatusPill
            label={t(`knowledgeItems.status.${status}`)}
            color={statusColor(status)}
            testId={`detail-status-${status}`}
            title={status === 'failed' ? item.indexError ?? undefined : undefined}
          />
          <div className="relative ml-auto w-[354px] shrink-0">
            <Search
              size={16}
              className="pointer-events-none absolute left-[13px] top-1/2 -translate-y-1/2 text-[var(--color-text-subtle)]"
            />
            <UiInput
              placeholder={t('knowledgeItems.detail.searchPlaceholder')}
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              className="h-[42px] w-full rounded-[10px] border border-[var(--color-border)] bg-[var(--color-surface-low)] pl-10 pr-3.5 text-[16px] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-subtle)] focus-visible:border-[var(--color-accent)] focus-visible:bg-[var(--color-surface)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]"
              aria-label={t('knowledgeItems.detail.searchPlaceholder')}
              data-testid="detail-chunk-search"
            />
          </div>
        </div>

        {/* 分块列表 */}
        <div className="min-h-0 flex-1 overflow-y-auto pt-[18px]">
          {chunksQuery.isLoading ? (
            <LoadingState />
          ) : chunksQuery.isError ? (
            <EmptyState title={t('common.error')} />
          ) : chunks.length === 0 ? (
            <EmptyState
              title={
                keyword.trim()
                  ? t('knowledgeItems.detail.noSearchMatch')
                  : t('knowledgeItems.chunks.empty')
              }
            />
          ) : (
            <div className="flex flex-col gap-3" data-testid="detail-chunk-list">
              {chunks.map((chunk, i) => (
                <ChunkCard
                  key={chunk.id ?? `chunk-${i}`}
                  chunk={chunk}
                  index={i}
                  togglePending={toggleMutation.isPending}
                  onToggle={(c, enabled) => {
                    if (c.id) {
                      toggleMutation.mutate({ chunkId: c.id, enabled });
                    }
                  }}
                  onEdit={openEditor}
                  onDelete={(c) => setDeleteTarget(c)}
                  onOpen={openEditor}
                />
              ))}
            </div>
          )}
        </div>

        {/* 列表到底提示 */}
        {showList ? (
          <p className="shrink-0 py-[18px] pb-6 text-center text-sm text-[var(--color-text-subtle)]">
            {t('knowledgeItems.detail.allLoaded')}
          </p>
        ) : null}
      </main>

      {/* ── 右侧元数据面板 ───────────────────────────────────── */}
      <KnowledgeItemInfoPanel
        item={item}
        chunks={allChunks}
        kb={kb}
        className="w-[340px] 2xl:w-[397px]"
      />

      <InsertIndexModal
        open={insertOpen}
        onClose={() => setInsertOpen(false)}
        itemId={item.id}
        itemName={item.name}
        onDone={refresh}
      />
      <InsertIndexModal
        open={Boolean(editingChunk)}
        onClose={() => setEditingChunk(null)}
        itemId={item.id}
        itemName={item.name}
        chunk={editingChunk}
        onDone={refresh}
      />
      {deleteTarget ? (
        <ConfirmDialog
          title={t('knowledgeItems.chunks.deleteTitle')}
          message={t('knowledgeItems.chunks.deleteConfirm')}
          danger
          onConfirm={() => deleteTarget.id && deleteMutation.mutate(deleteTarget.id)}
          onCancel={() => setDeleteTarget(null)}
        />
      ) : null}
      <KnowledgeItemsRenameModal
        target={renameOpen ? item : null}
        value={renameValue}
        onValueChange={setRenameValue}
        onClose={() => setRenameOpen(false)}
        onConfirm={() => {
          const next = renameValue.trim();
          if (!next || next === item.name) {
            setRenameOpen(false);
            return;
          }
          renameMutation.mutate(next);
        }}
      />
      {tagOpen ? (
        <TagEditModal
          key={item.id}
          knowledge_item={item}
          saving={tagsMutation.isPending}
          onClose={() => setTagOpen(false)}
          onSave={(_, tags) => tagsMutation.mutate(tags)}
        />
      ) : null}
      {itemDeleteOpen ? (
        <ConfirmDialog
          title={t('knowledgeItems.action.delete', { defaultValue: '删除' })}
          message={t('knowledgeItems.list.deleteConfirm', { name: item.name })}
          danger
          onConfirm={() => deleteItemMutation.mutate()}
          onCancel={() => setItemDeleteOpen(false)}
        />
      ) : null}
    </div>
  );
}
