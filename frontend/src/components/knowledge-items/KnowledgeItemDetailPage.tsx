import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Dropdown } from 'antd';
import { ArrowLeft, FileText, List, Search } from '@/components/icons/modules';
import type { KnowledgeItemChunk } from '../../api/client/knowledgeItems';
import {
  deleteKnowledgeItemChunk,
  getKnowledgeItem,
  listKnowledgeItemChunks,
  toggleKnowledgeItemChunk,
} from '@/data/knowledge_items';
import { useKbDetail } from '../knowledge-base/detail/useKbDetail';
import { useMutation as useExtraMutation } from '@tanstack/react-query';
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
import { exportChunks, type ChunkExportFormat } from './chunkExport';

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
  const location = useLocation();
  // 详情页在 App 的 `*` 通配路由下渲染，useParams 拿不到 :id，
  // 直接从 pathname 解析（与 viewRoutes 的前缀判断保持一致）。
  const id = location.pathname.startsWith('/knowledge-items/')
    ? location.pathname.slice('/knowledge-items/'.length).split('/')[0] || undefined
    : undefined;
  const queryClient = useQueryClient();
  const [keyword, setKeyword] = useState('');
  const [insertOpen, setInsertOpen] = useState(false);
  const [editingChunk, setEditingChunk] = useState<KnowledgeItemChunk | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<KnowledgeItemChunk | null>(null);

  const itemQuery = useQuery({
    queryKey: ['knowledge-item-detail', id],
    queryFn: () => getKnowledgeItem(id!),
    enabled: Boolean(id),
  });
  const chunksQuery = useQuery({
    queryKey: ['knowledge_item-chunks', id],
    queryFn: () => listKnowledgeItemChunks(id!),
    enabled: Boolean(id),
  });
  const item = itemQuery.data;
  const kbQuery = useKbDetail(item?.knowledgeBaseId ?? undefined);
  const kb = kbQuery.data;

  const toggleMutation = useMutation({
    mutationFn: (v: { chunkId: string; enabled: boolean }) =>
      toggleKnowledgeItemChunk(id!, v.chunkId, v.enabled),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ['knowledge_item-chunks', id] }),
  });
  const deleteMutation = useExtraMutation({
    mutationFn: (chunkId: string) => deleteKnowledgeItemChunk(id!, chunkId),
    onSuccess: () => {
      setDeleteTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['knowledge_item-chunks', id] });
      void queryClient.invalidateQueries({ queryKey: ['knowledge-item-detail', id] });
    },
  });

  const allChunks = chunksQuery.data ?? [];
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
  };

  const handleExport = (format: ChunkExportFormat) => {
    exportChunks(item?.name ?? 'chunks', allChunks, format);
  };

  const openEditor = (chunk: KnowledgeItemChunk) => setEditingChunk(chunk);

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
                onClick={() => setInsertOpen(true)}
                className="h-10 px-5 text-[16px] font-normal"
              >
                {t('knowledgeItems.detail.insert')}
              </UiButton>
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
            label={
              item.indexed
                ? t('knowledgeItems.dataset.statusReady')
                : t('knowledgeItems.dataset.statusWaiting')
            }
            color={statusColor(item.indexed ? 'indexed' : 'pending')}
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
    </div>
  );
}
