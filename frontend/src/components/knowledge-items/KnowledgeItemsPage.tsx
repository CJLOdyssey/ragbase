import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type SetStateAction,
} from 'react';
import { listKnowledgeBases } from '@/data/knowledge_bases';
import {
  getIndexProgressBatch,
  listKnowledgeItems,
  type IndexProgress,
} from '@/data/knowledge_items';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import type { KnowledgeItem } from '../../types/knowledgeItems';
import KnowledgeItemsDefaultView from './KnowledgeItemsDefaultView';
import KnowledgeItemsDialogs from './KnowledgeItemsDialogs';
import KnowledgeItemsFastGptView from './KnowledgeItemsFastGptView';
import type { ViewMode } from './KnowledgeItemsHeader';
import { type IndexingEntry } from './knowledgeItemUtils';
import { useKnowledgeItemActions } from './useKnowledgeItemActions';
import ImportWizardHost from './import-wizard/ImportWizardHost';
import { useKnowledgeItemBump } from './useKnowledgeItemBump';
import { useKnowledgeItemSelection } from './useKnowledgeItemSelection';
import { useIsMobile } from '../../hooks/useMediaQuery';

const INDEX_POLL_MS = 3000;

export interface KnowledgeItemsWorkspaceProps {
  /** 详情页数据集视图：只展示该知识库下的条目，并锁定归属。 */
  scopeKbId?: string;
  /** 嵌入详情页时隐藏页级标题，避免与详情页头部重复。 */
  embedded?: boolean;
  /** 详情页传来的知识库名，用于空态与上传归属提示。 */
  scopeKbName?: string;
  /** 数据集页 FastGPT 式布局：扁平文件表 + 顶部文件数/搜索/标签。 */
  fastgpt?: boolean;
}

export function KnowledgeItemsWorkspace({
  scopeKbId,
  embedded = false,
  scopeKbName,
  fastgpt = false,
}: KnowledgeItemsWorkspaceProps) {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<ViewMode>(isMobile ? 'grid' : 'table');
  const [dragging, setDragging] = useState(false);
  const [renameTarget, setRenameTarget] = useState<KnowledgeItem | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<KnowledgeItem | null>(null);
  const [chunksTarget, setChunksTarget] = useState<KnowledgeItem | null>(null);
  const [previewTarget, setPreviewTarget] = useState<KnowledgeItem | null>(
    null,
  );
  const [urlImportOpen, setUrlImportOpen] = useState(false);
  const [urlValue, setUrlValue] = useState('');
  const [urlName, setUrlName] = useState('');
  const [indexing, setIndexing] = useState<IndexingEntry[]>([]);
  const [progressState, setProgressState] = useState<{
    progress: Record<string, IndexProgress>;
    ignoredBatch?: Record<string, IndexProgress>;
  }>({ progress: {} });
  const [now, setNow] = useState(Date.now);

  // 索引任务有截止时间：通过定时器推进渲染快照，避免在 render 中读取时钟。
  useEffect(() => {
    if (indexing.length === 0) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [indexing.length]);

  const { data: knowledgeItems = [], isLoading } = useQuery({
    queryKey: ['knowledgeItems', scopeKbId ?? 'all'],
    queryFn: () =>
      listKnowledgeItems(
        scopeKbId ? { knowledge_base_id: scopeKbId } : undefined,
      ),
    refetchInterval: (query) => {
      const live = indexing.filter((i) => i.deadline > now);
      if (live.length === 0) return false;
      const list = query.state.data as KnowledgeItem[] | undefined;
      const pending = list?.some((a) =>
        live.some((i) => i.id === a.id && !a.indexed),
      );
      return pending ? INDEX_POLL_MS : false;
    },
  });

  // 未分类面板的库选项 — 与知识库页共享同一缓存键
  const { data: kbs = [] } = useQuery({
    queryKey: ['knowledge-bases'],
    queryFn: listKnowledgeBases,
  });

  const liveIndexIds = Array.from(
    new Set(indexing.filter((i) => i.deadline > now).map((i) => i.id)),
  );
  const { data: batchProgress } = useQuery({
    queryKey: ['knowledgeItems-progress', liveIndexIds],
    queryFn: () => getIndexProgressBatch(liveIndexIds),
    enabled: liveIndexIds.length > 0,
    refetchInterval: liveIndexIds.length > 0 ? INDEX_POLL_MS : false,
  });

  // 新索引任务会清除旧进度：忽略清除前尚未刷新的批次，等新响应再合并。
  const setProgressMap = useCallback<
    React.Dispatch<SetStateAction<Record<string, IndexProgress>>>
  >(
    (update) => {
      setProgressState((prev) => ({
        progress: typeof update === 'function' ? update(prev.progress) : update,
        ignoredBatch: batchProgress,
      }));
    },
    [batchProgress],
  );
  const progressMap = useMemo(
    () =>
      progressState.ignoredBatch === batchProgress
        ? progressState.progress
        : { ...progressState.progress, ...batchProgress },
    [progressState, batchProgress],
  );

  const {
    search,
    setSearch,
    formats,
    setFormats,
    statuses,
    setStatuses,
    kbFilter,
    setKbFilter,
    timeRange,
    setTimeRange,
    customFrom,
    setCustomFrom,
    customTo,
    setCustomTo,
    sortField,
    sortDir,
    stats,
    filteredKnowledgeItems,
    sortedKnowledgeItems,
    handleSort,
  } = useKnowledgeItemSelection(knowledgeItems, indexing, progressMap);

  const {
    uploadMutation,
    renameMutation,
    deleteMutation,
    indexMutation,
    retryIndexMutation,
    assignMutation,
    urlImportMutation,
    setTagsMutation,
    handleDownload: handleDownloadKnowledgeItem,
    validateAndUpload,
  } = useKnowledgeItemActions(
    setIndexing,
    setProgressMap,
    setRenameTarget,
    setDeleteTarget,
    setUrlImportOpen,
    setUrlValue,
    setUrlName,
    urlValue,
    urlName,
    scopeKbId,
  );

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const files = e.dataTransfer.files;
    for (let i = 0; i < files.length; i += 1) validateAndUpload(files[i]);
  };

  const handleRenameConfirm = () => {
    if (!renameTarget) return;
    const rawBase = renameValue.trim();
    if (!rawBase) return;
    // 仅允许 basename，禁止路径与扩展名篡改
    if (rawBase.includes('/') || rawBase.includes('\\')) return;
    const sanitizedBase = rawBase.split('.')[0] || rawBase;
    const idx = renameTarget.name.lastIndexOf('.');
    const ext = idx > 0 ? renameTarget.name.slice(idx) : '';
    const fullName = (sanitizedBase + ext).slice(0, 256);
    renameMutation.mutate({ id: renameTarget.id, name: fullName });
  };

  // 知识库筛选态：'all' | 'unassigned' | <kbId>（banner「立即处理」与工具栏下拉共用）
  const uncategorizedCount = useMemo(
    () => knowledgeItems.filter((a) => !a.knowledgeBaseId).length,
    [knowledgeItems],
  );

  const handleDownload = async (knowledge_item: KnowledgeItem) => {
    // 下载逻辑收敛到 useKnowledgeItemActions（SoC）
    await handleDownloadKnowledgeItem(knowledge_item);
  };

  const { bump } = useKnowledgeItemBump(scrollRef);

  const handlePreview = (knowledge_item: KnowledgeItem) => {
    // 点击文件改为跳转独立详情页（不再打开预览弹窗）。
    bump(knowledge_item);
    navigate(`/knowledge-items/${knowledge_item.id}`);
  };

  const [tagTarget, setTagTarget] = useState<KnowledgeItem | null>(null);
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  // 四步导入向导：只在数据集视图（已归属知识库）可打开。
  const [wizardOpen, setWizardOpen] = useState(false);

  useEffect(() => {
    setNewMenuOpen(false);
  }, [scopeKbId]);

  // setTagsMutation 收敛到 useKnowledgeItemActions；关闭弹窗是页面编排职责，
  // 通过 mutate(vars, { onSuccess }) 注入而非复制请求逻辑。
  const handleTagsSave = (id: string, tags: string[]) => {
    setTagsMutation.mutate(
      { id, tags },
      { onSuccess: () => setTagTarget(null) },
    );
  };

  const handleChunks = (knowledge_item: KnowledgeItem) => {
    setChunksTarget(knowledge_item);
    bump(knowledge_item);
  };

  const handleDownloadWithBump = async (knowledge_item: KnowledgeItem) => {
    bump(knowledge_item);
    await handleDownload(knowledge_item);
  };

  const showEmpty = !isLoading && knowledgeItems.length === 0;
  const visibleItems = sortedKnowledgeItems;
  const showFilteredEmpty =
    !isLoading && knowledgeItems.length > 0 && visibleItems.length === 0;

  const datasetEmptyMessage = isLoading
    ? ''
    : knowledgeItems.length === 0
      ? t('knowledgeItems.dataset.empty', {
          defaultValue: '数据集空空如也',
        })
      : t('knowledgeItems.dataset.emptySearch', {
          defaultValue: '没有匹配的文件',
        });

  const handleRenameStart = (a: KnowledgeItem) => {
    setRenameTarget(a);
    const idx = a.name.lastIndexOf('.');
    setRenameValue(idx > 0 ? a.name.slice(0, idx) : a.name);
  };

  const dialogs = (
    <KnowledgeItemsDialogs      tagTarget={tagTarget}
      onTagsClose={() => setTagTarget(null)}
      onTagsSave={handleTagsSave}
      tagsSaving={setTagsMutation.isPending}
      renameTarget={renameTarget}
      renameValue={renameValue}
      onRenameValueChange={setRenameValue}
      onRenameClose={() => setRenameTarget(null)}
      onRenameConfirm={handleRenameConfirm}
      deleteTarget={deleteTarget}
      onDeleteConfirm={() =>
        deleteTarget && deleteMutation.mutate(deleteTarget.id)
      }
      onDeleteCancel={() => setDeleteTarget(null)}
      urlOpen={urlImportOpen}
      urlValue={urlValue}
      urlName={urlName}
      onUrlChange={setUrlValue}
      onUrlNameChange={setUrlName}
      onUrlClose={() => setUrlImportOpen(false)}
      onUrlSubmit={() => urlImportMutation.mutate()}
      urlSubmitting={urlImportMutation.isPending}
      chunksTarget={chunksTarget}
      onChunksClose={() => setChunksTarget(null)}
      previewTarget={previewTarget}
      indexing={indexing}
      progressMap={progressMap}
      onPreviewClose={() => setPreviewTarget(null)}
      onPreviewChunks={(a) => {
        setPreviewTarget(null);
        setChunksTarget(a);
      }}
    />
  );

  // 向导只在打开时挂载：每次打开都是全新的空向导，避免上一次的文件残留。
  const scopedKb = scopeKbId
    ? kbs.find((kb) => kb.id === scopeKbId)
    : undefined;
  const wizardNode =
    wizardOpen && scopeKbId ? (
      <ImportWizardHost
        kbId={scopeKbId}
        initialConfig={scopedKb?.parserConfig}
        onClose={() => setWizardOpen(false)}
        onFinished={() => {
          setWizardOpen(false);
          queryClient.invalidateQueries({ queryKey: ['knowledgeItems'] });
          queryClient.invalidateQueries({ queryKey: ['knowledge-bases'] });
        }}
      />
    ) : null;

  if (fastgpt) {
    return (
      <>
        <KnowledgeItemsFastGptView
          knowledgeItems={knowledgeItems}
          scopeKbName={scopeKbName}
          scopeKbId={scopeKbId}
          search={search}
          onSearch={setSearch}
          newMenuOpen={newMenuOpen}
          onNewMenu={setNewMenuOpen}
          uploadPending={uploadMutation.isPending}
          dragging={dragging}
          onDragging={setDragging}
          onDrop={handleDrop}
          isLoading={isLoading}
          visibleItems={visibleItems}
          datasetEmptyMessage={datasetEmptyMessage}
          indexing={indexing}
          progressMap={progressMap}
          sortField={sortField}
          sortDir={sortDir}
          onSort={handleSort}
          onPreview={handlePreview}
          onChunks={handleChunks}
          onRename={handleRenameStart}
          onDelete={setDeleteTarget}
          onDownload={handleDownloadWithBump}
          onIndex={(id) => indexMutation.mutate(id)}
          onRetry={(id) => retryIndexMutation.mutate(id)}
          onUrlImport={() => setUrlImportOpen(true)}
          kbs={kbs}
          onAssign={(knowledgeItemId, kbId) =>
            assignMutation.mutate({ knowledgeItemId, kbId })
          }
          validateAndUpload={validateAndUpload}
          onTextDataset={scopeKbId ? () => setWizardOpen(true) : undefined}
          dialogs={dialogs}
        />
        {wizardNode}
      </>
    );
  }

  return (
    <KnowledgeItemsDefaultView
      embedded={embedded}
      scopeKbId={scopeKbId}
      scopeKbName={scopeKbName}
      view={view}
      onViewChange={setView}
      onUrlImport={() => setUrlImportOpen(true)}
      fileInputRef={fileInputRef}
      uploadPending={uploadMutation.isPending}
      onFileSelect={validateAndUpload}
      scrollRef={scrollRef}
      dragging={dragging}
      onDragging={setDragging}
      onDrop={handleDrop}
      isLoading={isLoading}
      showEmpty={showEmpty}
      showFilteredEmpty={showFilteredEmpty}
      uncategorizedCount={uncategorizedCount}
      kbFilter={kbFilter}
      kbs={kbs}
      onKbFilter={setKbFilter}
      stats={stats}
      filteredCount={filteredKnowledgeItems.length}
      search={search}
      onSearch={setSearch}
      formats={formats}
      onFormatsChange={setFormats}
      statuses={statuses}
      onStatusesChange={setStatuses}
      timeRange={timeRange}
      onTimeRangeChange={setTimeRange}
      customFrom={customFrom}
      customTo={customTo}
      onCustomTimeChange={(f, to) => {
        setCustomFrom(f);
        setCustomTo(to);
      }}
      visibleItems={visibleItems}
      sortedKnowledgeItems={sortedKnowledgeItems}
      indexing={indexing}
      progressMap={progressMap}
      sortField={sortField}
      sortDir={sortDir}
      onSort={handleSort}
      onPreview={handlePreview}
      onChunks={handleChunks}
      onRename={handleRenameStart}
      onTags={setTagTarget}
      onDelete={setDeleteTarget}
      onDownload={handleDownloadWithBump}
      onIndex={(id) => indexMutation.mutate(id)}
      onRetry={(id) => retryIndexMutation.mutate(id)}
      onAssign={(knowledgeItemId, kbId) =>
        assignMutation.mutate({ knowledgeItemId, kbId })
      }
      dialogs={dialogs}
    />
  );
}

/** 独立知识条目页：保留原路由 /knowledgeItems 的默认入口。 */
export default function KnowledgeItemsPage() {
  return <KnowledgeItemsWorkspace />;
}
