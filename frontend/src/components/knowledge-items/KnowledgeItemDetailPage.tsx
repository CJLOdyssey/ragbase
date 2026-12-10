import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Dropdown } from 'antd';
import {
  ArrowLeft,
  ChevronDown,
  Download,
  FileText,
  Plus,
  Search,
} from '@/components/icons/modules';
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
import UiIconButton from '@/ui/icon_button';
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
 *   顶栏：返回 / 文件名 + 集合标签 + 统计 + 已就绪徽标 │ 导出分块 ▾ │ 调整训练参数(置灰) │ 插入
 *   左侧：分块卡片区（搜索 + ChunkCard 列表，点击卡片进入编辑弹窗）
 *   右侧：元数据面板（KnowledgeItemInfoPanel，16 字段 + 查看原始内容）
 *
 * 全部使用项目原语（src/ui/*）与共享组件（shared/*），无自建样式体系。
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
  const tags = item.tags ?? [];

  return (
    <div className="flex flex-col h-full overflow-hidden bg-[var(--color-canvas)] text-[var(--color-text-primary)]">
      {/* ── 顶栏 ─────────────────────────────────────────────── */}
      <header className="flex items-center gap-3 px-5 py-3 border-b border-[var(--color-border)] bg-[var(--color-surface)]">
        <UiIconButton
          variant="ghost"
          aria-label={t('common.back', { defaultValue: '返回' })}
          onClick={() => navigate(-1)}
        >
          <ArrowLeft size={16} />
        </UiIconButton>
        <FileText size={18} className="text-[var(--color-text-muted)] shrink-0" />
        <div className="flex flex-col gap-0.5 min-w-0">
          <span
            className="text-[15px] font-medium text-[var(--color-text-primary)] whitespace-nowrap overflow-hidden text-ellipsis"
            title={item.name}
          >
            {item.name}
          </span>
          <div className="flex items-center gap-1.5">
            {tags.map((tag) => (
              <span
                key={tag}
                className="px-2 py-0.5 rounded-full text-2xs bg-[var(--color-accent)]/10 text-[var(--color-accent)] border border-[var(--color-accent)]/30"
              >
                {tag}
              </span>
            ))}
            <span className="text-xs text-[var(--color-text-muted)]">
              {t('knowledgeItems.detail.statsLine', {
                data: allChunks.length,
                index: enabledCount,
              })}
            </span>
          </div>
        </div>
        <StatusPill
          label={
            item.indexed
              ? t('knowledgeItems.dataset.statusReady')
              : t('knowledgeItems.dataset.statusWaiting')
          }
          color={statusColor(item.indexed ? 'indexed' : 'pending')}
        />
        <div className="flex-1" />
        <div className="flex items-center gap-2">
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
            <UiButton variant="secondary" leadingIcon={<Download size={14} />} trailingIcon={<ChevronDown size={12} />}>
              {t('knowledgeItems.detail.exportChunks')}
            </UiButton>
          </Dropdown>
          <UiButton variant="secondary" disabled title={t('knowledgeItems.detail.trainParamsDisabled')}>
            {t('knowledgeItems.detail.trainParams')}
          </UiButton>
          <UiButton
            variant="primary"
            leadingIcon={<Plus size={14} />}
            onClick={() => setInsertOpen(true)}
          >
            {t('knowledgeItems.detail.insert')}
          </UiButton>
        </div>
      </header>

      {/* ── 主体：左分块区 + 右元数据面板 ───────────────────── */}
      <div className="flex flex-1 min-h-0">
        <main className="flex-1 min-w-0 overflow-y-auto px-6 py-5">
          <div className="relative mb-4">
            <Search
              size={14}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)] pointer-events-none"
            />
            <UiInput
              uiSize="md"
              placeholder={t('knowledgeItems.detail.searchPlaceholder')}
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              className="pl-8"
              aria-label={t('knowledgeItems.detail.searchPlaceholder')}
              data-testid="detail-chunk-search"
            />
          </div>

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
        </main>

        <KnowledgeItemInfoPanel
          item={item}
          chunks={allChunks}
          kb={kb}
          className="w-[320px] shrink-0 border-l border-[var(--color-border)] bg-[var(--color-surface)] overflow-y-auto px-5 py-5"
        />
      </div>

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
